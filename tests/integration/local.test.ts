import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { blank, db, draft, oneEntry, save } from "../../src/infra/db/local";
it("persists drafts, rejects competing editors", async () => {
  const day = "2024-02-29",
    data = {
      ...blank(day),
      entries: [{ text: "合成", at: new Date().toISOString() }],
    };
  await draft({ day, text: "草稿", base: 0, index: -1, token: "a" });
  db.close();
  await db.open();
  expect((await db.drafts.get(day))?.text).toBe("草稿");
  await expect(save(data, 0)).rejects.toThrow();
  await save(data, 0, "a");
  expect(await db.drafts.count()).toBe(0);
  await expect(save(data, 0)).rejects.toThrow();
  await save({ ...data, summary: "总结" }, 1);
  await expect(
    db.transaction("rw", db.pages, db.drafts, async () => {
      await save(data, 2);
      throw Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect((await db.pages.get(day))?.version).toBe(2);
});
it("keeps one entry per day after repeated edits", async () => {
  const day = "2025-03-10";
  const at = "2025-03-10T08:00:00Z";
  const merged = oneEntry({
    day,
    entries: [
      { text: "第一段", at },
      { text: "第二段", at },
    ],
    summary: "总结",
    stale: false,
  });
  expect(merged.entries).toHaveLength(1);
  expect(merged.entries[0]!.text).toBe("第一段\n\n第二段");
  expect(merged.stale).toBe(true);

  let data = { ...blank(day), entries: [{ text: "v1", at }] };
  await save(data, 0);
  for (let i = 2; i <= 5; i++) {
    data = { ...data, entries: [{ text: "v" + i, at }] };
    await save(data, i - 1);
  }
  expect((await db.pages.get(day))?.entries[0]?.text).toBe("v5");
});
it("saves summaries without adding a body history version", async () => {
  const day = "2025-04-01",
    at = "2025-04-01T08:00:00Z";
  const data = { ...blank(day), entries: [{ text: "正文", at }] };
  await save(data, 0);
  await save({ ...data, summary: "总结一" }, 1);
  await save({ ...data, summary: "总结二" }, 2);
  const page = await db.pages.get(day);
  expect(page?.version).toBe(3);
  expect(page?.summary).toBe("总结二");
});
it("removes obsolete snapshots during upgrade without losing live or deleted pages", async () => {
  db.close();
  await db.delete();
  const legacy = new Dexie("LifeLogLocal");
  legacy.version(5).stores({
    pages: "day,updated",
    drafts: "day",
    history: "[day+version],day",
    trash: "id,expires",
    reviews: "id",
  });
  const page = {
    ...blank("2026-12-22"),
    version: 2,
    updated: new Date().toISOString(),
    summary: "保留",
    entries: [{ at: new Date().toISOString(), text: "原文" }],
  };
  const old = { ...page, version: 1, summary: "旧稿" };
  await legacy.table("pages").put({ ...page, bodyVersion: 2 });
  await legacy.table("history").put(old);
  const expires = Date.now() + 86400000;
  await legacy.table("trash").put({
    id: "deleted",
    expires,
    page: { ...page, bodyVersion: 2 },
    history: [old],
  });
  legacy.close();
  await db.open();
  expect(db.backendDB().objectStoreNames.contains("history")).toBe(false);
  expect(await db.pages.get(page.day)).toStrictEqual(page);
  expect(await db.trash.get("deleted")).toStrictEqual({
    id: "deleted",
    expires,
    page,
  });
});
