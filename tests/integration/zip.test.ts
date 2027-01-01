import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import {
  ZipReader,
  BlobReader,
  ZipWriter,
  BlobWriter,
  TextReader,
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
} from "@zip.js/zip.js";
import {
  pack,
  planBackupVolumes,
  unpack,
  unpackWithPassword,
} from "../../src/infra/export/archive";
import { inspectImport, restore } from "../../src/infra/db/restore";
import { db, snapshot } from "../../src/infra/db/local";
import { deletePhoto, maxPhotoBytes } from "../../src/infra/db/photos";
import { build, source, weekSource } from "../../src/features/review/reviews";
const at = "2024-02-29T15:59:59Z";
const p = {
  day: "2024-02-29",
  entries: [
    { text: "\ufeff原文🌈\r\n\n---\n\n", at },
    { text: "同日第二条", at: "2024-02-29T16:13:25Z" },
  ],
  summary: "总结\n",
  stale: true,
};
it("exports readable UTF8 and restores precise boundaries and stale flag", async () => {
  const pages = [p, { ...p, day: "2024-03-01", summary: "", stale: false }];
  const file = await pack(pages);
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const all = await zip.getEntries();
  expect(all.map((e) => e.filename)).toEqual([
    "2024-02/2024-02-29-原始日记.md",
    "2024-02/2024-02-29-AI总结.md",
    "2024-03/2024-03-01-原始日记.md",
    "index.json",
  ]);
  const raw = all[0]!;
  if (raw.directory) throw Error();
  const body = await raw.getData(new TextWriter());
  expect(body.match(/^## .* UTC[+-]\d\d:\d\d/gm)).toHaveLength(2);
  expect(body).toContain(":25 UTC");
  const summary = all[1]!;
  if (summary.directory) throw Error();
  expect(await summary.getData(new TextWriter())).toBe("总结\n");
  await zip.close();
  expect((await unpack(file)).records).toEqual(pages);
  expect((await inspectImport(pages)).fresh.length).toBe(2);
  expect(await db.pages.count()).toBe(0);
  await restore(await inspectImport(pages), {});
  expect((await inspectImport(pages)).identical).toBe(2);
  expect(
    (await inspectImport([{ ...p, summary: "冲突" }])).conflicts.map(
      (c) => c.local.day,
    ),
  ).toEqual([p.day]);
  expect((await db.pages.get(p.day))?.summary).toBe(p.summary);
});
it("encrypts the archive with a password and reads it back", async () => {
  const file = await pack([p], undefined, undefined, "秘密");
  await expect(unpack(file, "秘密")).resolves.toBeTruthy();
  await expect(unpack(file, "错误")).rejects.toThrow();
  await expect(unpackWithPassword(file, "错误")).rejects.toThrow();
  const { records } = await unpackWithPassword(file, "秘密");
  expect(records).toEqual([p]);
  const plain = await pack([p]);
  expect((await unpackWithPassword(plain, "秘密")).records).toEqual([p]);
});

const photoMeta = {
  id: "c8898b35-772a-4ebd-9907-f3a8cc509837",
  day: "2024-02-29",
  added: 1709180000000,
  updated: 1709180000001,
  title: "旅行",
  description: "海边",
};
const jpeg = Uint8Array.of(0xff, 0xd8, 0xfe, 0xff, 0xd9);
const photo = { ...photoMeta, image: jpeg.buffer };
const photoExtras = { weeks: [], reviews: [], photos: [photo] };

it("plans independent encrypted ZIPs without dropping photos or deletion records", async () => {
  const secondPhoto = {
    ...photo,
    id: "11111111-1111-4111-8111-111111111111",
    day: "2024-03-01",
    title: "散步",
    description: "早上的公园",
  };
  const deletedId = "22222222-2222-4222-8222-222222222222";
  const volumes = planBackupVolumes(
    {
      records: [p],
      extras: {
        ...photoExtras,
        photos: [photo, secondPhoto],
        deletedPhotos: [deletedId],
      },
    },
    2300,
  );
  const results = [];
  for (const volume of volumes) {
    const file = await volume.pack("秘密");
    expect(file.size).toBeLessThan(2300);
    results.push(await unpack(file, "秘密"));
  }
  expect(results).toHaveLength(4);
  expect(results.flatMap((result) => result.records)).toEqual([p]);
  expect(results.flatMap((result) => result.extras?.photos ?? [])).toEqual([
    photo,
    secondPhoto,
  ]);
  expect(
    results.flatMap((result) => result.extras?.deletedPhotos ?? []),
  ).toEqual([deletedId]);
});

it("plans a single archive for a small backup and detects a photo it cannot preserve", async () => {
  const payload = { records: [p], extras: photoExtras };
  expect(planBackupVolumes(payload)).toHaveLength(1);
  expect(() =>
    planBackupVolumes({
      ...payload,
      extras: {
        ...photoExtras,
        photos: [{ ...photo, image: new ArrayBuffer(4) }],
      },
    }),
  ).toThrow();
});

it("stores JPEG bytes in a password-protected photo-only archive", async () => {
  const password = "照片";
  const file = await pack([], undefined, photoExtras, password);
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const all = await zip.getEntries();
  expect(all.map((entry) => entry.filename)).toEqual([
    `照片/${photo.id}.jpg`,
    "index.json",
  ]);
  const [image, index] = all;
  if (!image || !index || image.directory || index.directory) throw Error();
  expect(await image.getData(new Uint8ArrayWriter(), { password })).toEqual(
    jpeg,
  );
  const manifest = JSON.parse(
    await index.getData(new TextWriter(), { password }),
  );
  expect(manifest.format).toBe("LifeLog-local-5");
  expect(manifest.photos).toEqual([photoMeta]);
  await zip.close();
  await expect(unpack(file)).rejects.toThrow();
  const archive = await unpack(file, password);
  expect(archive.records).toEqual([]);
  expect(archive.extras?.photos).toEqual([photo]);
});

it("rejects missing, unlisted, invalid, and oversized photo entries", async () => {
  await expect(
    pack([], undefined, {
      ...photoExtras,
      photos: [{ ...photo, image: new ArrayBuffer(maxPhotoBytes + 1) }],
    }),
  ).rejects.toThrow();
  for (const [format, photos, filename, image] of [
    ["LifeLog-local-5", [photoMeta], undefined, jpeg],
    ["LifeLog-local-5", [photoMeta], "../photo.jpg", jpeg],
    [
      "LifeLog-local-5",
      [photoMeta],
      `照片/${photo.id}.jpg`,
      Uint8Array.of(1, 2, 3),
    ],
    ["LifeLog-local-5", [photoMeta, photoMeta], `照片/${photo.id}.jpg`, jpeg],
    ["LifeLog-local-4", undefined, `照片/${photo.id}.jpg`, jpeg],
  ] as const) {
    const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
    if (filename) await zip.add(filename, new Uint8ArrayReader(image));
    await zip.add(
      "index.json",
      new TextReader(
        JSON.stringify({
          format,
          photos,
          days: [],
          weeks: [
            {
              start: "2024-02-26",
              updated: at,
            },
          ],
        }),
      ),
    );
    await zip.add("周记/2024-02-26.md", new TextReader("周记"));
    await expect(unpack(await zip.close())).rejects.toThrow();
  }
});

it("adds missing photos but preserves local edits and deletion markers", async () => {
  await db.photos.clear();
  await db.photoDeletions.clear();
  const inspect = () => inspectImport([], photoExtras);
  const initial = await inspect();
  expect(initial.extras?.photos).toEqual([photo]);
  await restore(initial, {});
  expect(await db.photos.get(photo.id)).toEqual(photo);
  await db.photos.update(photo.id, { title: "本机编辑" });
  const repeated = await inspect();
  expect(repeated.skippedPhotos).toBe(1);
  await restore(repeated, {});
  expect((await db.photos.get(photo.id))?.title).toBe("本机编辑");
  await deletePhoto(photo.id);
  const deleted = await inspect();
  expect(deleted.skippedPhotos).toBe(1);
  await restore(deleted, {});
  expect(await db.photos.get(photo.id)).toBeUndefined();
  await expect(restore(initial, {})).rejects.toThrow();
});

it("rejects broken archives and unsafe paths", async () => {
  await expect(unpack(new Blob(["bad"]))).rejects.toThrow();
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await writer.add("../bad", new TextReader("x"));
  await expect(unpack(await writer.close())).rejects.toThrow();
});
it("imports the previous daily layout", async () => {
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await zip.add(p.day + "/原始日记.md", new TextReader("旧文"));
  await zip.add(
    "index.json",
    new TextReader(
      JSON.stringify({
        format: "LifeLog-local-1",
        days: [
          {
            day: p.day,
            entries: [{ at, length: 2 }],
            summary: false,
            stale: false,
          },
        ],
      }),
    ),
  );
  expect((await unpack(await zip.close())).records[0]?.entries).toEqual([
    { at, text: "旧文" },
  ]);
});
it("requires explicit choices, rechecks versions", async () => {
  const local = { ...p, day: "2025-01-05" };
  const incoming = {
    ...local,
    entries: [...local.entries, { text: "追加", at }],
    summary: "其他",
  };
  await restore(await inspectImport([local]), {});
  const plan = await inspectImport([incoming]);
  await expect(restore(plan, {})).rejects.toThrow();
  expect(await restore(plan, { [local.day]: "local" })).toBe(0);
  await restore(plan, { [local.day]: "both" });
  expect((await db.pages.get(local.day))?.entries).toHaveLength(1);
  expect((await db.pages.get(local.day))?.entries[0]!.text).toContain("追加");
  await expect(restore(plan, { [local.day]: "incoming" })).rejects.toThrow();
  await restore(await inspectImport([incoming]), { [local.day]: "incoming" });
  expect((await db.pages.get(local.day))?.summary).toBe("其他");
});
it("never writes over a new draft or partially imports a stale preview", async () => {
  const a = { ...p, day: "2025-06-01" },
    b = { ...p, day: "2025-06-02" };
  const plan = await inspectImport([a, b]);
  await db.drafts.put({
    day: b.day,
    index: -1,
    base: 0,
    text: "草稿",
    token: "draft",
  });
  await expect(restore(plan, {})).rejects.toThrow();
  expect(await db.pages.get(a.day)).toBeUndefined();
  expect((await inspectImport([a, b])).drafts).toEqual([b.day]);
});
it("exports only portable settings and rejects invalid endpoints", async () => {
  const cloud = {
    base: "https://api.example.org/v1",
    model: "example",
    prompt: "自定义提示词",
  };
  const settings = { ...cloud, key: "synthetic-only" };
  const file = await pack([], settings);
  expect(await unpack(file)).toEqual({ records: [], cloud });
  await expect(
    pack([], { ...cloud, base: "http://external.example.org" }),
  ).rejects.toThrow();
});

it("round trips a weekly journal and all review levels", async () => {
  const week = {
    start: "2026-12-21",
    text: "周记内容",
    updated: "2026-12-23T00:00:00Z",
  };
  const reviews = ["2026-12", "2026", "all"].map((id) => ({
    id,
    text: id + " 总结",
    revision: id,
    source: "old",
    generatedAt: Date.parse(week.updated),
  }));
  const blob = await pack([], undefined, { weeks: [week], reviews });
  const archive = await unpack(blob);
  expect(archive.extras).toEqual({ weeks: [week], reviews });
  await restore(await inspectImport(archive.records, archive.extras), {});
  expect(await db.weeks.get(week.start)).toEqual(week);
  expect(await db.reviews.bulkGet(reviews.map((p) => p.id))).toEqual(reviews);
  const again = await inspectImport(archive.records, archive.extras);
  expect(again.extras).toEqual({ weeks: [], reviews: [] });
});

it("v4 restores drafts against new versions and preserves trash expiry", async () => {
  const day = "2021-01-02";
  const page = {
    ...p,
    day,
    entries: p.entries.slice(0, 1),
    version: 6,
    updated: at,
  };
  const trash = { id: "removed", expires: Date.now() + 60000, page };
  const d = { day, text: "draft", token: "old", base: 6 };
  const { records, extras } = await unpack(
    await pack([{ ...p, day, entries: page.entries }], undefined, {
      weeks: [],
      reviews: [],
      trash: [trash, { ...trash, id: "expired", expires: 1 }],
      drafts: [d, { ...d, day: "2021-01-03", base: 0 }],
    }),
  );
  const inspect = () => inspectImport(records, extras);
  await restore(await inspect(), {});
  expect(await db.trash.get("removed")).toEqual(trash);
  expect(await db.trash.get("expired")).toBeUndefined();
  expect(await db.drafts.get(day)).toMatchObject({
    base: 1,
    text: "draft",
  });
  expect((await db.drafts.get(day))?.token).not.toBe(d.token);
  expect((await db.drafts.get("2021-01-03"))?.base).toBe(0);
  expect((await inspect()).extras).toMatchObject({ drafts: [], trash: [] });
  await db.drafts.delete(day);
  const plan = await inspect();
  await db.drafts.add(d);
  await expect(restore(plan, {})).rejects.toThrow();
  expect(await db.drafts.get(day)).toEqual(d);
});

it("keeps weekly source and month review fresh after zip round trip", async () => {
  await Promise.all([
    db.pages.clear(),
    db.weeks.clear(),
    db.reviews.clear(),
    db.drafts.clear(),
    db.trash.clear(),
  ]);
  const day = "2026-12-26";
  const page = {
    day,
    entries: [{ at: "2026-12-26T10:00:00Z", text: "原文" }],
    summary: "整理稿",
    stale: false,
    version: 2,
    updated: "2026-12-26T10:00:00Z",
  };
  const week = {
    start: "2026-12-21",
    text: "周记内容",
    updated: "2026-12-27T00:00:00Z",
    source: "zip:" + JSON.stringify([day]),
  };
  const month = {
    id: "2026-12",
    text: "月记内容",
    revision: "rev",
    source: source(
      build("2026-12", [page], new Map(), [{ ...week, source: "" }]),
    ),
    generatedAt: Date.parse(week.updated),
  };
  const blob = await pack([snapshot(page)], undefined, {
    weeks: [week],
    reviews: [month],
  });
  const { records, extras } = await unpack(blob);
  expect(extras?.weeks[0]).toEqual(week);
  await restore(await inspectImport(records, extras), {});
  const pages = await db.pages.toArray();
  const weeks = await db.weeks.toArray();
  const reviews = new Map((await db.reviews.toArray()).map((r) => [r.id, r]));
  expect(weeks[0]?.source).toBe(weekSource(pages));
  const node = build("2026-12", pages, reviews, weeks);
  expect(node.children[0]?.stale).toBe(false);
  expect(node.stale).toBe(false);
});
