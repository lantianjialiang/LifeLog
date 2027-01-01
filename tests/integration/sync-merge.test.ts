import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearStorage, installStorage } from "../helpers/storage";
import { installGitHub, resetRemote, type Remote } from "../helpers/github";
import { blank, db, save } from "../../src/infra/db/local";
import * as engine from "../../src/infra/sync/engine";
import { saveRepo } from "../../src/infra/sync/config";

const repo = { owner: "owner", repo: "repo", branch: "main" };

beforeEach(async () => {
  installStorage();
  clearStorage();
  resetRemote();
  await db.pages.clear();
  await db.drafts.clear();
  await db.weeks.clear();
  await db.reviews.clear();
  await db.trash.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("never overwrites a hand written weekly journal without consent", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await db.weeks.put({
    start: "2026-12-21",
    text: "本机手写的周记",
    updated: "2026-12-27T00:00:00Z",
  });
  remote.files.set("2026-12.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      weeks: [
        {
          start: "2026-12-21",
          text: "云端更新的周记",
          updated: "2026-12-29T00:00:00Z",
        },
      ],
    }),
    sha: "sha-remote",
  });

  const pulled = await engine.pull();
  expect(pulled.updates.weeks).toHaveLength(1);
  expect(pulled.plan.conflicts).toHaveLength(0);

  const result = await engine.sync();
  expect(result.updates).toBe(1);
  expect(result.pushed).toBe(0);
  expect((await db.weeks.get("2026-12-21"))?.text).toBe("本机手写的周记");

  await engine.apply(pulled, {}, undefined, true);
  expect((await db.weeks.get("2026-12-21"))?.text).toBe("云端更新的周记");
});

it("keeps the local weekly journal when the cloud copy is not accepted", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await db.weeks.put({
    start: "2026-12-21",
    text: "本机手写的周记",
    updated: "2026-12-27T00:00:00Z",
  });
  remote.files.set("2026-12.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      weeks: [
        {
          start: "2026-12-21",
          text: "云端更新的周记",
          updated: "2026-12-29T00:00:00Z",
        },
      ],
    }),
    sha: "sha-remote",
  });

  const pulled = await engine.pull();
  await engine.apply(pulled, {});
  expect((await db.weeks.get("2026-12-21"))?.text).toBe("本机手写的周记");
});

it("propagates a deletion made on another device", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "会被删除的一天" }],
    },
    0,
  );
  await engine.sync();

  // 另一台设备删掉了这一天并上传。
  remote.files.set("2026/12/_sync.json", {
    text: JSON.stringify({
      format: "lifelog-markdown-1",
      shard: { format: "lifelog-sync-1", updated: new Date().toISOString() },
      days: [],
    }),
    sha: "sha-after-delete",
  });

  const pulled = await engine.pull();
  expect(pulled.deleted.map((item) => item.day)).toEqual(["2026-12-01"]);
  expect(pulled.plan.conflicts).toHaveLength(0);

  await engine.apply(pulled, { "2026-12-01": "incoming" });
  expect(await db.pages.get("2026-12-01")).toBeUndefined();
  expect(await db.trash.count()).toBe(1);
});

it("keeps the local day when a remote deletion is not accepted", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "保留的一天" }],
    },
    0,
  );
  await engine.sync();
  remote.files.set("2026/12/_sync.json", {
    text: JSON.stringify({
      format: "lifelog-markdown-1",
      shard: { format: "lifelog-sync-1", updated: new Date().toISOString() },
      days: [],
    }),
    sha: "sha-after-delete",
  });

  const pulled = await engine.pull();
  await engine.apply(pulled, { "2026-12-01": "local" });
  expect((await db.pages.get("2026-12-01"))?.entries[0]?.text).toBe(
    "保留的一天",
  );
});

it("skips a file in the repository that is not LifeLog data", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  remote.files.set("notes.json", { text: "{}", sha: "sha-notes" });
  remote.files.set("2026-12.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      days: [
        {
          day: "2026-12-01",
          entries: [{ at: "2026-12-01T08:00:00Z", text: "正常的一天" }],
          summary: "",
          stale: false,
        },
      ],
    }),
    sha: "sha-remote",
  });

  const pulled = await engine.pull();
  expect(pulled.skipped).toEqual(["notes.json"]);
  expect(pulled.plan.fresh).toHaveLength(1);
});

it("never writes the repository token into an exported archive", async () => {
  installStorage();
  const token = "github_pat_" + "z".repeat(45);
  await saveRepo(repo, token);
  const { pack, unpack } = await import("../../src/infra/export/archive");
  const file = await pack([
    {
      day: "2026-12-01",
      entries: [{ at: "2026-12-01T08:00:00Z", text: "正文" }],
      summary: "",
      stale: false,
    },
  ]);
  const archive = await unpack(file);
  expect(JSON.stringify(archive)).not.toContain(token);
});

it("deleting an entry clears the draft so the day can be restored", async () => {
  const remote: Remote = { files: new Map() };
  installGitHub(remote);
  await saveRepo(repo, "token");
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "正文" }],
    },
    0,
  );
  await db.drafts.put({
    day: "2026-12-01",
    text: "未保存的草稿",
    base: 1,
    token: "draft",
  });
  const { discard, recover } = await import("../../src/infra/db/local");
  const page = await db.pages.get("2026-12-01");
  await discard(page!);
  expect(await db.drafts.get("2026-12-01")).toBeUndefined();
  const item = await db.trash.toCollection().first();
  await recover(item!.id);
  expect((await db.pages.get("2026-12-01"))?.entries[0]?.text).toBe("正文");
});
