import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db, save } from "../../src/infra/db/local";
import { buildBackup, collectBackup } from "../../src/infra/export/snapshot";
import { unpack } from "../../src/infra/export/archive";
import {
  clearSnapshots,
  countSnapshots,
  latestSnapshot,
  saveSnapshot,
} from "../../src/infra/export/snapshots";

const at = "2024-02-29T15:59:59Z";
const photoId = "11111111-1111-4111-8111-111111111111";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer;

beforeEach(async () => {
  await db.transaction("rw", db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
  await clearSnapshots();
});

it("collects only the requested month's photos, days, drafts and reviews", async () => {
  await seed();
  await db.photos.put({
    id: "22222222-2222-4222-8222-222222222222",
    day: "2024-03-01",
    added: 1000,
    image: jpeg,
    title: "下个月",
    description: "",
  });
  await db.reviews.put({
    id: "2024-02",
    text: "二月",
    source: "",
    revision: "test",
  });
  const february = await collectBackup("2024-02");
  expect(february.records.map(({ day }) => day)).toEqual(["2024-02-29"]);
  expect(february.extras.photos?.map(({ id }) => id)).toEqual([photoId]);
  expect(february.extras.weeks.map(({ start }) => start)).toEqual([
    "2024-02-26",
  ]);
  expect(february.extras.reviews.map(({ id }) => id)).toEqual(["2024-02"]);
  expect(february.extras.drafts).toEqual([]);
  expect(february.extras.deletedPhotos).toBeUndefined();
});

async function seed() {
  await save(
    {
      day: "2024-02-29",
      entries: [{ at, text: "正文" }],
      summary: "总结",
      stale: false,
    },
    0,
  );
  await db.drafts.put({
    day: "2024-03-01",
    text: "草稿",
    base: 1,
    token: "t",
  });
  await db.weeks.put({ start: "2024-02-26", text: "周记", updated: at });
  await db.reviews.put({
    id: "2024",
    text: "年度总结",
    source: "auto",
    revision: "r",
  });
  await db.photos.put({
    id: photoId,
    day: "2024-02-29",
    added: 1,
    image: jpeg,
    title: "照片",
    description: "",
  });
  await db.trash.put({
    id: "kept",
    page: {
      day: "2024-02-28",
      entries: [{ at, text: "删掉的" }],
      summary: "",
      stale: false,
      version: 1,
      updated: at,
    },
    expires: Date.now() + 86400000,
  });
  await db.trash.put({
    id: "expired",
    page: {
      day: "2024-02-27",
      entries: [{ at, text: "过期的" }],
      summary: "",
      stale: false,
      version: 1,
      updated: at,
    },
    expires: Date.now() - 1000,
  });
}

it("collects every table into one payload and drops expired trash", async () => {
  await seed();
  const payload = await collectBackup();
  expect(payload.records).toHaveLength(1);
  expect(payload.records[0]!.entries[0]!.text).toBe("正文");
  expect(payload.records[0]!.summary).toBe("总结");
  expect(payload.extras.weeks).toHaveLength(1);
  expect(payload.extras.reviews).toHaveLength(1);
  expect(payload.extras.drafts).toHaveLength(1);
  expect(payload.extras.photos).toHaveLength(1);
  expect(payload.extras.trash?.map((one) => one.id)).toEqual(["kept"]);
  // 版本号和更新时间不进归档，导入时重新计算。
  expect(payload.records[0]).not.toHaveProperty("version");
});

it("round-trips every table through a ZIP archive", async () => {
  await seed();
  const payload = await collectBackup();
  const { blob } = await buildBackup({
    ...payload,
    extras: {
      ...payload.extras,
      settings: {
        language: "zh",
        theme: "light",
        style: "colorful",
        profile: { nickname: "测试", avatar: null },
      },
    },
  });
  const back = await unpack(blob);
  expect(back.records).toHaveLength(1);
  expect(back.records[0]!.entries[0]!.text).toBe("正文");
  expect(back.records[0]!.summary).toBe("总结");
  expect(back.extras?.weeks?.[0]?.text).toBe("周记");
  expect(back.extras?.reviews?.[0]?.text).toBe("年度总结");
  expect(back.extras?.drafts?.[0]?.text).toBe("草稿");
  expect(back.extras?.photos?.[0]?.title).toBe("照片");
  expect(back.extras?.trash?.[0]?.id).toBe("kept");
});

it("keeps only the newest automatic backups", async () => {
  await clearSnapshots();
  for (let i = 0; i < 5; i++) await saveSnapshot(new Blob(["backup" + i]), i);
  expect(await countSnapshots()).toBe(3);
  expect((await latestSnapshot())?.days).toBe(4);
});
