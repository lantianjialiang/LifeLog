import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { blank, db, draft, save } from "../../src/infra/db/local";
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
