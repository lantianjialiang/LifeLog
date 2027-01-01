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
const monthFile = "2026/12/_sync.json";
const originalFile = "2026/12/2026-12-01.md";
const summaryFile = "2026/12/2026-12-01-AI整理稿.md";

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
      entries: [{ at: "2026-12-01T08:00:00Z", text: "甲\n  来去 🚶\n" }],
      summary: "## 20261201\n\n出门散步。\n",
    },
    0,
  );

  expect((await engine.sync()).pushed).toBe(1);
  expect([...remote.files.keys()]).toEqual([
    originalFile,
    summaryFile,
    monthFile,
  ]);
  const body = JSON.parse(remote.files.get(monthFile)!.text);
  expect(body.format).toBe("lifelog-markdown-1");
  expect(body.days[0].day).toBe("2026-12-01");
  expect(remote.files.get(originalFile)?.text).toBe("甲\n  来去 🚶\n");
  expect(remote.files.get(summaryFile)?.text).toBe(
    "## 20261201\n\n出门散步。\n",
  );
  expect(remote.files.get(monthFile)?.text).not.toContain("出门散步");
  await db.pages.clear();
  clearStorage();
  await saveRepo(repo, "token");
  await engine.sync();
  expect(await db.pages.get("2026-12-01")).toMatchObject({
    entries: [{ at: "2026-12-01T08:00:00Z", text: "甲\n  来去 🚶\n" }],
    summary: "## 20261201\n\n出门散步。\n",
  });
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
  expect((await engine.sync()).pushed).toBe(1);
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
  expect((await engine.sync()).pushed).toBe(0);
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
  expect((await engine.sync()).pushed).toBe(1);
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
  await expect(engine.sync()).rejects.toThrow();
  expect(remote.photos!.size).toBe(1);
  expect(remote.files.has("photos.json")).toBe(false);
  remote.failPhotoIndex = false;
  expect((await engine.sync()).pushed).toBe(1);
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
  expect((await engine.sync()).pushed).toBe(1);
  expect((await engine.sync()).pushed).toBe(0);
  expect(engine.getStatus().message).toContain("已是最新");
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
  const result = await engine.confirm(pulled, { "2026-12-01": "both" });
  expect(result.pushed).toBe(1);
  const page = await db.pages.get("2026-12-01");
  expect(page?.entries).toHaveLength(1);
  expect(page?.entries[0]?.text).toContain("甲");
  expect(page?.entries[0]?.text).toContain("乙");

  expect(remote.files.get(originalFile)?.text).toContain("乙");
  expect(JSON.parse(remote.files.get(monthFile)!.text).format).toBe(
    "lifelog-markdown-1",
  );
  expect(remote.files.get("2026-12.json")?.sha).toBe("sha-other-device");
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

it("migrates a legacy month and publishes a second year without rewriting the legacy file", async () => {
  const october = "2025-10-03";
  const legacy = {
    sha: "older-month",
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: "2025-10-03T10:00:00Z",
      days: [
        {
          ...remoteDay("旧版记录", "2025-10-03T09:00:00Z"),
          day: october,
          summary: "旧版整理",
        },
      ],
    }),
  };
  const remote: Remote = { files: new Map([["2025-10.json", legacy]]) };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(remoteDay("新版记录", "2026-12-01T08:00:00Z"), 0);
  expect((await engine.sync()).pending).toBe(0);
  expect(remote.files.get("2025-10.json")).toEqual(legacy);
  expect(remote.files.get("2025/10/2025-10-03.md")?.text).toBe("旧版记录");
  expect(remote.files.get("2025/10/2025-10-03-AI整理稿.md")?.text).toBe(
    "旧版整理",
  );
  expect(remote.files.get(originalFile)?.text).toBe("新版记录");
  expect(remote.files.get(summaryFile)?.text).toContain("暂无 AI 整理稿");
  await db.pages.clear();
  clearStorage();
  await saveRepo(repo, "token");
  expect((await engine.sync()).applied).toBe(2);
  expect((await db.pages.get(october))?.summary).toBe("旧版整理");
  expect((await db.pages.get("2026-12-01"))?.summary).toBe("");
});

it("restores the previous committed Markdown if publishing the month index fails", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  const original = await save(remoteDay("上一份", "2026-12-01T08:00:00Z"), 0);
  await engine.sync();
  const previous = remote.files.get(monthFile);
  await save({ ...original, summary: "新的整理稿" }, original.version);
  remote.failMonthIndex = true;
  await expect(engine.sync()).rejects.toThrow();
  expect(remote.files.get(monthFile)).toEqual(previous);
  expect(remote.files.get(summaryFile)?.text).toBe("新的整理稿");
  const unchangedOriginal = remote.files.get(originalFile);

  clearStorage();
  await saveRepo(repo, "token");
  const reloaded = await engine.pull();
  expect(reloaded.plan.conflicts[0]?.incoming.summary).toBe("");

  remote.failMonthIndex = false;
  await engine.confirm(reloaded, { "2026-12-01": "local" });
  expect(remote.files.get(monthFile)).not.toEqual(previous);
  expect(remote.files.get(originalFile)).toEqual(unchangedOriginal);
});

it("refuses to sync with a repository that is not private", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote, false);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: remoteDay("甲", "2026-12-01T08:00:00Z").entries,
    },
    0,
  );
  await expect(engine.sync()).rejects.toThrow(/私有仓库|private repository/);
  expect(remote.files.size).toBe(0);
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
  await expect(engine.pull()).rejects.toThrow(/owner\/repo.*Contents/);
});

it("distinguishes an inaccessible branch list from an empty repository", async () => {
  await saveRepo(repo, "token");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("/branches")
        ? new Response(null, { status: 404 })
        : Response.json({ private: true, default_branch: "main" }),
    ),
  );
  await expect(engine.verify(repo, "token")).rejects.toThrow(
    /分支列表.*Contents/,
  );
  vi.mocked(fetch).mockImplementation(async (url) =>
    url.toString().includes("/branches")
      ? Response.json([])
      : Response.json({ private: true, default_branch: "main" }),
  );
  await expect(engine.verify(repo, "token")).resolves.toMatchObject({
    empty: true,
  });
});

it("does not treat a tree 404 as an empty branch when the root is not confirmed empty", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(remoteDay("不要覆盖远端", "2026-12-01T08:00:00Z"), 0);
  const request = fetch;
  const inaccessible = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes("/git/trees/"))
      return new Response(null, { status: 404 });
    if (input.includes("/contents?ref="))
      return Response.json([{ name: "lifelog", type: "dir" }]);
    return request(input, init);
  });
  vi.stubGlobal("fetch", inaccessible);
  await expect(engine.sync()).rejects.toThrow(/分支 main 的备份目录/);
  expect(
    inaccessible.mock.calls.some(([, init]) => init?.method === "PUT"),
  ).toBe(false);
  expect(remote.files.size).toBe(0);
});

it("does not overwrite a file that changed on the server", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  remote.files.set("2026-12.json", { text: "{}", sha: "sha-current" });
  await expect(
    writeFile(repo, "token", "lifelog/2026-12.json", "new", "sha-outdated"),
  ).rejects.toThrow(/远端|remote/);
});

it("uploads using the compared SHA when the remote file changes after the directory read", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(remoteDay("最初的版本", "2026-12-01T08:00:00Z"), 0);
  await engine.sync();
  const page = (await db.pages.get("2026-12-01"))!;
  await save(remoteDay("本机的新版本", "2026-12-01T09:00:00Z"), page.version);

  const request = fetch;
  const newer = { sha: "newer", text: "newer remote bytes" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const response = await request(input, init);
      if (input.includes("/git/trees/")) remote.files.set(monthFile, newer);
      return response;
    }),
  );

  await expect(engine.sync()).rejects.toThrow(/远端|remote/);
  expect(remote.files.get(monthFile)).toEqual(newer);
});

it("schedules a real save and does not schedule its own imported changes", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const stop = engine.startAutoSync();
  try {
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(engine.getStatus().phase).toBe("idle"));
    await save(remoteDay("自动上传", "2026-12-01T08:00:00Z"), 0);
    await vi.advanceTimersByTimeAsync(8000);
    await vi.waitFor(() => expect(remote.files.has(monthFile)).toBe(true));
    await vi.waitFor(() => expect(engine.getStatus().phase).toBe("idle"));
    remote.files.set("2026-11.json", {
      sha: "new-day",
      text: JSON.stringify({
        format: "lifelog-sync-1",
        updated: new Date().toISOString(),
        days: [
          {
            ...remoteDay("自动取回", "2026-11-30T08:00:00Z"),
            day: "2026-11-30",
          },
        ],
      }),
    });
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1500);
    await vi.waitFor(async () =>
      expect(await db.pages.get("2026-11-30")).toBeDefined(),
    );
    await vi.waitFor(() => expect(engine.getStatus().phase).toBe("idle"));
    const requests = vi.mocked(fetch).mock.calls.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(vi.mocked(fetch).mock.calls).toHaveLength(requests);
  } finally {
    stop();
    vi.useRealTimers();
  }
});

it("rejects a stale confirmation before applying its choices", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(remoteDay("本机原文", "2026-12-01T08:00:00Z"), 0);
  remote.files.set("2026-12.json", {
    sha: "preview-sha",
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      days: [remoteDay("云端预览", "2026-12-01T09:00:00Z")],
    }),
  });
  const { pulled, pending } = await engine.sync();
  expect(pending).toBe(1);
  expect(engine.getStatus().preview).toBe(pulled);
  const newer = { sha: "newer", text: "newer remote bytes" };
  remote.files.set("2026-12.json", newer);

  await expect(
    engine.confirm(pulled, { "2026-12-01": "incoming" }),
  ).rejects.toThrow(/远端|remote/);
  expect((await db.pages.get("2026-12-01"))?.entries[0]?.text).toBe("本机原文");
  expect(remote.files.get("2026-12.json")).toEqual(newer);
});
