import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db, oneEntry } from "../../src/infra/db/local";
import { inspectImport, restore } from "../../src/infra/db/restore";
import { pack, unpack } from "../../src/infra/export/archive";

const at = "2024-02-29T15:59:59Z";
const later = "2024-02-29T18:00:00Z";

beforeEach(async () => {
  await db.transaction("rw", db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
});

const week = {
  start: "2024-02-26",
  text: "归档里的周记",
  updated: at,
};
const review = {
  id: "2024-02",
  text: "归档里的总结",
  revision: "r",
  source: "auto",
};

it("keeps a weekly journal written after the preview was made", async () => {
  const plan = await inspectImport([], { weeks: [week], reviews: [] });
  expect(plan.extras?.weeks).toHaveLength(1);
  // 预览之后本机写下了同一周的周记，导入不能把它悄悄覆盖掉。
  await db.weeks.put({
    start: week.start,
    text: "本机写的周记",
    updated: later,
  });
  await restore(plan, {});
  expect((await db.weeks.get(week.start))?.text).toBe("本机写的周记");
});

it("overwrites a weekly journal only when the user agreed", async () => {
  const plan = await inspectImport([], { weeks: [week], reviews: [] });
  await db.weeks.put({
    start: week.start,
    text: "本机写的周记",
    updated: later,
  });
  await restore({ ...plan, replace: { weeks: [week.start] } }, {});
  expect((await db.weeks.get(week.start))?.text).toBe("归档里的周记");
});

it("keeps a review written after the preview was made", async () => {
  const plan = await inspectImport([], { weeks: [], reviews: [review] });
  await db.reviews.put({ ...review, text: "本机写的总结" });
  await restore(plan, {});
  expect((await db.reviews.get(review.id))?.text).toBe("本机写的总结");
  await restore({ ...plan, replace: { reviews: [review.id] } }, {});
  expect((await db.reviews.get(review.id))?.text).toBe("归档里的总结");
});

it("stops with a clear message when a draft appears after the preview", async () => {
  const day = "2024-03-01";
  const plan = await inspectImport([], {
    weeks: [],
    reviews: [],
    drafts: [{ day, text: "归档草稿", base: 0, token: "old" }],
  });
  expect(plan.extras?.drafts).toHaveLength(1);
  await db.drafts.put({ day, text: "本机草稿", base: 0, token: "local" });
  await expect(restore(plan, {})).rejects.toThrow(/草稿/);
  expect((await db.drafts.get(day))?.text).toBe("本机草稿");
});

it("does not resurrect a photo the archive says was deleted", async () => {
  const id = "22222222-2222-4222-8222-222222222222";
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer;
  const photo = {
    id,
    day: "2024-02-29",
    added: 1,
    image: jpeg,
    title: "照片",
    description: "",
  };
  const plan = await inspectImport([], {
    weeks: [],
    reviews: [],
    photos: [photo],
    deletedPhotos: [id],
  });
  expect(plan.extras?.photos).toEqual([]);
  expect(plan.skippedPhotos).toBe(1);
  await restore(plan, {});
  expect(await db.photos.get(id)).toBeUndefined();
  expect(await db.photoDeletions.get(id)).toBeTruthy();
});

it("treats a blank summary as no summary and keeps the text as it is", async () => {
  const blob = await pack([
    {
      day: "2024-03-02",
      entries: [{ at, text: "  正文  " }],
      summary: "   ",
      stale: false,
    },
  ]);
  const back = await unpack(blob);
  expect(back.records[0]?.summary).toBe("");
  expect(back.records[0]?.entries[0]?.text).toBe("  正文  ");
});

it("keeps the last modification time when entries are merged", () => {
  const merged = oneEntry({
    day: "2024-03-03",
    entries: [
      { at: "2024-03-03T08:00:00Z", text: "早" },
      { at: "2024-03-03T20:00:00Z", text: "晚" },
    ],
    summary: "",
    stale: false,
  });
  expect(merged.entries).toHaveLength(1);
  expect(merged.entries[0]?.at).toBe("2024-03-03T20:00:00Z");
  expect(merged.entries[0]?.text).toBe("早\n\n晚");
});
