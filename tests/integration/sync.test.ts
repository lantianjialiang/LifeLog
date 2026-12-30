import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearStorage, installStorage } from "../helpers/storage";
import { installGitHub, resetRemote, type Remote } from "../helpers/github";
import { blank, db, save } from "../../src/infra/db/local";
import * as engine from "../../src/infra/sync/engine";
import { saveRepo } from "../../src/infra/sync/config";
import { writeFile } from "../../src/infra/github/client";
import { deletePhoto, editPhoto } from "../../src/infra/db/photos";

const repo = { owner: "owner", repo: "repo", branch: "main" };

function remoteDay(text: string, at: string) {
  return {
    day: "2026-12-01",
    entries: [{ at, text }],
    summary: "",
    stale: false,
  };
}

beforeEach(async () => {
  installStorage();
  clearStorage();
  resetRemote();
  await db.pages.clear();
  await db.drafts.clear();
  await db.weeks.clear();
  await db.reviews.clear();
  await db.trash.clear();
  await db.photos.clear();
  await db.photoDeletions.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("uploads local days to the private repository", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "甲" }],
    },
    0,
  );

  expect(await engine.push()).toBe(1);
  expect([...remote.files.keys()]).toEqual(["2026-12.json"]);
  const body = JSON.parse(remote.files.get("2026-12.json")!.text);
  expect(body.format).toBe("lifelog-sync-1");
  expect(body.days[0].day).toBe("2026-12-01");
  expect(body.days[0].entries[0].text).toBe("甲");
});

it("stores JPEG files separately from the photo index and restores them by original date", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  const id = crypto.randomUUID();
  const image = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9);
  await db.photos.add({
    id,
    day: "2026-12-02",
    added: 123,
    title: "散步",
    description: "傍晚",
    image: image.buffer,
  });
  expect(await engine.push()).toBe(1);
  const path = `photos/2026-12/${id}.jpg`;
  expect([...remote.photos!.keys()]).toEqual([path]);
  expect([...remote.photos!.get(path)!.bytes]).toEqual([...image]);
  const index = JSON.parse(remote.files.get("photos.json")!.text);
  expect(index.photos).toEqual([
    {
      id,
      day: "2026-12-02",
      added: 123,
      title: "散步",
      description: "傍晚",
      sha: remote.photos!.get(path)!.sha,
      size: image.length,
    },
  ]);
  expect(await engine.push()).toBe(0);
  await db.photos.clear();
  const pulled = await engine.pull();
  expect(pulled.skipped).toEqual([]);
  expect(await db.photos.count()).toBe(0);
  await engine.apply(pulled, {});
  const restored = (await db.photos.get(id))!;
  expect(restored).toMatchObject({
    day: "2026-12-02",
    title: "散步",
    description: "傍晚",
  });
  expect(new Uint8Array(restored.image)).toEqual(image);

  await editPhoto(id, "河边", "新说明");
  expect(await engine.push()).toBe(1);
  expect(remote.photos!.size).toBe(1);
  await db.photos.put(restored);
  await engine.sync();
  expect(await db.photos.get(id)).toMatchObject({
    title: "河边",
    description: "新说明",
  });

  await deletePhoto(id);
  await engine.sync();
  await db.photoDeletions.clear();
  await db.photos.put(restored);
  await engine.sync();
  expect(await db.photos.get(id)).toBeUndefined();
  expect(await db.photoDeletions.get(id)).toBeDefined();
});

it("reuses an identical JPEG if publication of the photo index is retried", async () => {
  const remote: Remote = { files: new Map(), failPhotoIndex: true };
  installGitHub(remote);
  await saveRepo(repo, "token");
  const image = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
  await db.photos.add({
    id: crypto.randomUUID(),
    day: "2026-12-04",
    added: 123,
    title: "",
    description: "",
    image: image.buffer,
  });
  await expect(engine.push()).rejects.toThrow();
  expect(remote.photos!.size).toBe(1);
  expect(remote.files.has("photos.json")).toBe(false);
  remote.failPhotoIndex = false;
  expect(await engine.push()).toBe(1);
  expect(remote.photos!.size).toBe(1);
  expect(remote.files.has("photos.json")).toBe(true);
});

it("skips uploading a shard that did not change", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "甲" }],
    },
    0,
  );
  expect(await engine.push()).toBe(1);
  expect(await engine.push()).toBe(0);
});

it("stops before uploading when a day differs from the cloud copy", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "甲" }],
    },
    0,
  );
  await engine.push();

  remote.files.set("2026-12.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      days: [remoteDay("乙", "2026-12-01T09:00:00Z")],
    }),
    sha: "sha-other-device",
  });

  const result = await engine.sync();
  expect(result.conflicts).toBe(1);
  expect(result.applied).toBe(0);
  expect(result.pushed).toBe(0);
  const body = JSON.parse(remote.files.get("2026-12.json")!.text);
  expect(body.days[0].entries[0].text).toBe("乙");
  expect((await db.pages.get("2026-12-01"))?.entries[0]?.text).toBe("甲");
});

it("merges both copies once the conflict is resolved and uploads the result", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "甲" }],
    },
    0,
  );
  await engine.push();
  remote.files.set("2026-12.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      days: [remoteDay("乙", "2026-12-01T09:00:00Z")],
    }),
    sha: "sha-other-device",
  });

  const pulled = await engine.pull();
  expect(pulled.plan.conflicts).toHaveLength(1);
  await engine.apply(pulled, { "2026-12-01": "both" });
  const page = await db.pages.get("2026-12-01");
  expect(page?.entries).toHaveLength(1);
  expect(page?.entries[0]?.text).toContain("甲");
  expect(page?.entries[0]?.text).toContain("乙");

  await engine.push();
  const body = JSON.parse(remote.files.get("2026-12.json")!.text);
  expect(body.days[0].entries[0].text).toContain("乙");
});

it("adds days that only exist in the cloud copy", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  remote.files.set("2026-12.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      days: [remoteDay("来自另一台设备", "2026-12-01T09:00:00Z")],
    }),
    sha: "sha-remote",
  });

  const pulled = await engine.pull();
  expect(pulled.plan.fresh).toHaveLength(1);
  expect(pulled.plan.conflicts).toHaveLength(0);
  await engine.apply(pulled, {});
  expect((await db.pages.get("2026-12-01"))?.entries[0]?.text).toBe(
    "来自另一台设备",
  );
});

it("refuses to sync with a repository that is not private", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote, false);
  await saveRepo(repo, "token");
  await expect(engine.pull()).rejects.toThrow(/私有仓库|private repository/);
});

it("reports an invalid token and a missing repository", async () => {
  await saveRepo(repo, "token");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("nope", { status: 401 })),
  );
  await expect(engine.pull()).rejects.toThrow(/令牌|token/);

  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("nope", { status: 404 })),
  );
  await expect(engine.pull()).rejects.toThrow(/找不到|not found/);
});

it("does not overwrite a file that changed on the server", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  remote.files.set("2026-12.json", { text: "{}", sha: "sha-current" });
  await expect(
    writeFile(repo, "token", "lifelog/2026-12.json", "new", "sha-outdated"),
  ).rejects.toThrow(/远端|remote/);
});
