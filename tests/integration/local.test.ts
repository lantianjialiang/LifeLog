import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { blank, db, draft, oneEntry, save } from "../../src/infra/db/local";
it("persists drafts, rejects competing editors and preserves history", async () => {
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
  expect((await db.history.get([day, 1]))?.summary).toBe("");
  await expect(
    db.transaction("rw", db.pages, db.history, db.drafts, async () => {
      await save(data, 2);
      throw Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect((await db.pages.get(day))?.version).toBe(2);
  expect(await db.history.count()).toBe(1);
});
it("keeps one entry per day and at most three history snapshots", async () => {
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
  const history = db.history.where("day").equals(day).reverse();
  expect(await history.count()).toBe(3);
  expect((await history.first())?.version).toBe(4);
  expect((await history.last())?.version).toBe(2);
});
