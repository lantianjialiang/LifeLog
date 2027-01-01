import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { blank, db, save, withBody } from "../../src/infra/db/local";
import { readDiary, readLastSnapshot } from "../../src/recovery/read";
import { saveSnapshot } from "../../src/infra/export/snapshots";

it("does not create a diary database when the recovery storage is empty", async () => {
  expect(await readDiary("")).toBeUndefined();
  expect(await indexedDB.databases()).toEqual([]);
});

it("reads saved diary rows without modifying them", async () => {
  const day = "2024-02-29";
  await save(withBody(blank(day), "紧急导出原文"), 0);
  const rows = await readDiary("2024-02");
  expect(rows?.days[0]?.entries[0]?.text).toBe("紧急导出原文");
  expect((await db.pages.get(day))?.version).toBe(1);
});

it("can download a prior snapshot and report its missing photos", async () => {
  await saveSnapshot(new Blob(["sample ZIP"]), 3, 2);
  const snapshot = await readLastSnapshot();
  expect(snapshot).toMatchObject({ days: 3, skippedPhotos: 2 });
  expect(new TextDecoder().decode(snapshot?.data)).toBe("sample ZIP");
});
