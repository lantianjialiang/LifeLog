import {
  ZipWriter,
  ZipReader,
  BlobReader,
  BlobWriter,
  Uint8ArrayReader,
} from "@zip.js/zip.js";
import { z } from "zod";
import { t } from "../../app/language";
import { content, type Content } from "../db/local";
import { maxPhotoBytes, photoMetaSchema, validPhotoImage } from "../db/photos";
import { endpoint } from "../ai/local";
import {
  draftSchema,
  settingsSchema,
  trashSchema,
  type Extras,
} from "./schema";

const cloudSettings = z.strictObject({
  base: z
    .string()
    .trim()
    .refine((base) => {
      try {
        endpoint(base);
        return true;
      } catch {
        return false;
      }
    }),
  model: z.string().trim().min(1),
  weekPrompt: z.string().optional(),
  monthPrompt: z.string().optional(),
  yearPrompt: z.string().optional(),
  allPrompt: z.string().optional(),
  prompt: z.string().refine((text) => !!text.trim()),
});
export type CloudSettings = z.infer<typeof cloudSettings>;
export type BackupPayload = {
  records: Content[];
  extras: Extras;
  cloud?: CloudSettings;
};
const limit = 64 * 1024 * 1024;
const defaultVolumeBytes = 32 * 1024 * 1024;
const maxRows = 20000;
const separator = "\n\n---\n\n";
const weekMeta = z.strictObject({
  start: z.iso.date().refine((day) => new Date(day).getUTCDay() === 1),
  updated: z.iso.datetime(),
  source: z.string().optional(),
});
const reviewMeta = z.strictObject({
  id: z.string().regex(/^(?:all|\d{4}(?:-(?:0[1-9]|1[0-2]))?)$/),
  source: z.string(),
  revision: z.string().min(1),
  generatedAt: z.number().finite().nonnegative().optional(),
});
const index = z
  .strictObject({
    format: z.enum([
      "LifeLog-local-1",
      "LifeLog-local-2",
      "LifeLog-local-3",
      "LifeLog-local-4",
      "LifeLog-local-5",
      "LifeLog-local-6",
    ]),
    settings: settingsSchema.optional(),
    drafts: z.array(draftSchema).max(20000).optional(),
    trash: z.array(trashSchema).max(20000).optional(),
    cloud: cloudSettings.optional(),
    weeks: z.array(weekMeta).max(20000).optional(),
    reviews: z.array(reviewMeta).max(20000).optional(),
    photos: z.array(photoMetaSchema).max(20000).optional(),
    deletedPhotos: z.array(z.uuid()).max(20000).optional(),
    days: z
      .array(
        z.strictObject({
          day: z.iso.date(),
          entries: z.array(
            z.strictObject({
              at: z.iso.datetime(),
              length: z.int().positive(),
              offset: z.int().min(-840).max(840).optional(),
            }),
          ),
          summary: z.boolean(),
          stale: z.boolean(),
        }),
      )
      .max(20000),
  })
  .refine(
    (data) =>
      data.days.length > 0 ||
      !!data.cloud ||
      !!data.weeks?.length ||
      !!data.reviews?.length ||
      !!data.settings ||
      !!data.drafts?.length ||
      !!data.trash?.length ||
      !!data.photos?.length ||
      !!data.deletedPhotos?.length,
  );
function path(day: string) {
  return day.slice(0, 7) + "/" + day + "-";
}
function photoPath(id: string) {
  return "照片/" + id + ".jpg";
}
function heading(at: string, offset: number) {
  const local = new Date(Date.parse(at) + offset * 60000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  const abs = Math.abs(offset);
  return (
    "## " +
    local +
    " UTC" +
    (offset < 0 ? "-" : "+") +
    String(Math.floor(abs / 60)).padStart(2, "0") +
    ":" +
    String(abs % 60).padStart(2, "0") +
    "\n\n"
  );
}
/** 出错时尽量指出是归档里的哪一项，方便用户判断。 */
function check(ok: unknown, what?: string): asserts ok {
  if (!ok)
    throw Error(
      what
        ? t("归档内容无效：" + what, "Invalid archive content: " + what)
        : t("归档格式或大小无效", "Invalid archive format or size"),
    );
}

export type BackupVolume = { pack: (password?: string) => Promise<Blob> };

/**
 * Plan ZIPs without holding compressed archives in memory. An individual item
 * may exceed the target volume size when it still fits the import limit.
 */
export function planBackupVolumes(
  payload: BackupPayload,
  maxBytes = defaultVolumeBytes,
): BackupVolume[] {
  check(Number.isSafeInteger(maxBytes) && maxBytes > 0 && maxBytes <= limit);
  const encoder = new TextEncoder();
  const bytes = (text: string) => encoder.encode(text).byteLength;
  const jsonBytes = (value: unknown) => bytes(JSON.stringify(value));
  const empty = (): BackupPayload => ({
    records: [],
    extras: { weeks: [], reviews: [] },
  });
  const volumes: BackupVolume[] = [];
  let volume = empty();
  let size = 1024;
  const counters = new Map<string, number>();
  const seenPhotos = new Set<string>();
  function finish() {
    if (!counters.size) return;
    const { records, extras, cloud } = volume;
    volumes.push({
      async pack(password) {
        const report: { skippedPhotos?: number } = {};
        const blob = await pack(records, cloud, extras, password, report);
        check(!report.skippedPhotos);
        return blob;
      },
    });
    volume = empty();
    counters.clear();
    size = 1024;
  }
  // Each item contributes at most two ZIP entries. Include their names, both
  // copies of the headers, encryption overhead and manifest punctuation.
  function add(
    kind: string,
    length: number,
    write: (part: BackupPayload) => void,
  ) {
    const cost = length + 1024 + Math.ceil(length / 16383) * 5;
    check(cost + 1024 <= limit, kind);
    if (size + cost > maxBytes || counters.get(kind) === maxRows) finish();
    write(volume);
    size += cost;
    counters.set(kind, (counters.get(kind) ?? 0) + 1);
  }
  const drafts = new Map(
    payload.extras.drafts?.map((draft) => [draft.day, draft]),
  );
  for (const record of payload.records) {
    if (!record.entries.length && !record.summary.trim()) continue;
    const length = record.entries.reduce(
      (total, entry) =>
        total +
        bytes(entry.text) +
        bytes(heading(entry.at, -new Date(entry.at).getTimezoneOffset())) +
        separator.length +
        jsonBytes({ at: entry.at, length: entry.text.length, offset: -840 }) +
        1,
      jsonBytes({
        day: record.day,
        entries: [],
        summary: !!record.summary.trim(),
        stale: record.stale,
      }) + bytes(record.summary),
    );
    const draft = drafts.get(record.day);
    add("days", length + (draft ? jsonBytes(draft) + 1 : 0), (part) => {
      part.records.push(record);
      if (draft) (part.extras.drafts ??= []).push(draft);
    });
    if (draft) drafts.delete(record.day);
  }
  for (const week of payload.extras.weeks) {
    if (!week.text.trim()) continue;
    const { text, ...meta } = week;
    add("weeks", jsonBytes(meta) + bytes(text), (part) =>
      part.extras.weeks.push(week),
    );
  }
  for (const review of payload.extras.reviews) {
    if (!review.text.trim()) continue;
    const { text, ...meta } = review;
    add("reviews", jsonBytes(meta) + bytes(text), (part) =>
      part.extras.reviews.push(review),
    );
  }
  for (const draft of drafts.values()) {
    if (volume.extras.drafts?.length === maxRows) finish();
    add("drafts", jsonBytes(draft), (part) =>
      (part.extras.drafts ??= []).push(draft),
    );
  }
  for (const deleted of payload.extras.trash ?? []) {
    add("trash", jsonBytes(deleted), (part) =>
      (part.extras.trash ??= []).push(deleted),
    );
  }
  for (const deleted of payload.extras.deletedPhotos ?? []) {
    add("deletedPhotos", jsonBytes(deleted), (part) =>
      (part.extras.deletedPhotos ??= []).push(deleted),
    );
  }
  for (const photo of payload.extras.photos ?? []) {
    const { image, ...meta } = photo;
    check(!seenPhotos.has(meta.id) && validPhotoImage(image), meta.id);
    photoMetaSchema.parse(meta);
    seenPhotos.add(meta.id);
    add("photos", image.byteLength + jsonBytes(meta), (part) =>
      (part.extras.photos ??= []).push(photo),
    );
  }
  const { cloud } = payload;
  if (cloud) {
    const {
      base,
      model,
      prompt,
      weekPrompt,
      monthPrompt,
      yearPrompt,
      allPrompt,
    } = cloud;
    const settings = {
      base,
      model,
      prompt,
      weekPrompt,
      monthPrompt,
      yearPrompt,
      allPrompt,
    };
    add("cloud", jsonBytes(settings), (part) => {
      part.cloud = settings;
    });
  }
  const { settings } = payload.extras;
  if (settings) {
    add("settings", jsonBytes(settings), (part) => {
      part.extras.settings = settings;
    });
  }
  finish();
  return volumes;
}

export async function pack(
  records: Content[],
  cloud?: CloudSettings,
  extras?: Extras,
  password?: string,
  report?: { skippedPhotos?: number },
) {
  const writer = new ZipWriter(new BlobWriter("application/zip"), {
    useWebWorkers: false,
    ...(password ? { password } : {}),
  });
  const days: z.infer<typeof index>["days"] = [];
  let total = 0;
  async function addBytes(path: string, bytes: Uint8Array<ArrayBuffer>) {
    total += bytes.length;
    check(total <= limit);
    await writer.add(path, new Uint8ArrayReader(bytes));
  }
  function add(path: string, text: string) {
    return addBytes(path, new TextEncoder().encode(text));
  }
  for (const record of records) {
    const { day, entries, summary, stale } = content.parse(record);
    // 只有空白的总结按没有总结处理，免得导出后自己都导不回来。
    const hasSummary = !!summary.trim();
    if (!entries.length && !hasSummary) continue;
    const meta = entries.map((e) => ({
      at: e.at,
      length: e.text.length,
      offset: -new Date(e.at).getTimezoneOffset(),
    }));
    days.push({
      day,
      entries: meta,
      summary: hasSummary,
      stale,
    });
    await add(
      path(day) + "原始日记.md",
      entries
        .map((e, i) => heading(e.at, meta[i]!.offset) + e.text)
        .join(separator),
    );
    if (hasSummary) await add(path(day) + "AI总结.md", summary);
  }
  // 空白的周记和总结不写进归档，索引和文件保持一致。
  const weeks = (extras?.weeks ?? []).filter((week) => week.text.trim());
  const reviews = (extras?.reviews ?? []).filter((review) =>
    review.text.trim(),
  );
  for (const week of weeks) await add("周记/" + week.start + ".md", week.text);
  for (const review of reviews)
    await add("总结/" + review.id + ".md", review.text);
  const photoRows = extras?.photos ?? [];
  const photos: z.infer<typeof photoMetaSchema>[] = [];
  let skippedPhotos = 0;
  for (const { image, ...data } of photoRows) {
    // 坏照片或超出体积上限的照片跳过，归档仍然可以导入。
    if (
      photos.length >= 20000 ||
      !validPhotoImage(image) ||
      total + image.byteLength > limit
    ) {
      skippedPhotos++;
      continue;
    }
    const meta = photoMetaSchema.parse(data);
    photos.push(meta);
    await addBytes(photoPath(meta.id), new Uint8Array(image));
  }
  if (report) report.skippedPhotos = skippedPhotos;
  check(new Set(photos.map(({ id }) => id)).size === photos.length);
  await add(
    "index.json",
    JSON.stringify(
      index.parse({
        settings: extras?.settings,
        drafts: extras?.drafts,
        trash: extras?.trash,
        photos: photos.length ? photos : undefined,
        deletedPhotos: extras?.deletedPhotos?.length
          ? extras.deletedPhotos
          : undefined,
        format: extras?.deletedPhotos?.length
          ? "LifeLog-local-6"
          : photos.length
            ? "LifeLog-local-5"
            : extras?.settings || extras?.drafts || extras?.trash
              ? "LifeLog-local-4"
              : extras
                ? "LifeLog-local-3"
                : "LifeLog-local-2",
        weeks: weeks.length
          ? weeks.map(({ start, updated, source }) => ({
              start,
              updated,
              source,
            }))
          : undefined,
        reviews: reviews.length
          ? reviews.map(({ id, source, revision, generatedAt }) => ({
              id,
              source,
              revision,
              generatedAt,
            }))
          : undefined,
        days,
        cloud: cloud && {
          base: cloud.base,
          model: cloud.model,
          prompt: cloud.prompt,
          weekPrompt: cloud.weekPrompt,
          monthPrompt: cloud.monthPrompt,
          yearPrompt: cloud.yearPrompt,
          allPrompt: cloud.allPrompt,
        },
      }),
    ),
  );
  const result = await writer.close();
  check(result.size <= limit);
  return result;
}
/** 先按密码读取，失败再按无密码读取一次。 */
export async function unpackWithPassword(blob: Blob, password?: string) {
  if (password) {
    try {
      return await unpack(blob, password);
    } catch {
      // 密码不匹配时退回无密码再试一次
    }
  }
  return unpack(blob);
}

export async function unpack(blob: Blob, password?: string) {
  check(blob.size <= limit);
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const files = new Map<string, string>();
  const images = new Map<string, ArrayBuffer>();
  let total = 0;
  try {
    for await (const item of reader.getEntriesGenerator()) {
      const name = item.filename;
      const image = /^照片\/([0-9a-fA-F-]{36})\.jpg$/.exec(name);
      check(
        !item.directory &&
          files.size + images.size < 100001 &&
          !files.has(name) &&
          !images.has(name) &&
          (image
            ? images.size < 20000 &&
              item.uncompressedSize <= maxPhotoBytes &&
              photoMetaSchema.shape.id.safeParse(image[1]).success
            : files.size < 80001 &&
              /^(index\.json|(?:\d{4}-\d\d-\d\d\/|\d{4}-\d\d\/\d{4}-\d\d-\d\d-)(原始日记|AI总结)\.md|周记\/\d{4}-\d{2}-\d{2}\.md|总结\/(?:all|\d{4}(?:-\d{2})?)\.md)$/.test(
                name,
              )),
        name,
      );
      check(
        Number.isSafeInteger(item.uncompressedSize) &&
          item.uncompressedSize >= 0,
      );
      total += item.uncompressedSize;
      check(total <= limit);
      const bytes = new Uint8Array(item.uncompressedSize);
      let offset = 0;
      await item.getData(
        new WritableStream<Uint8Array>({
          write(part) {
            bytes.set(part, offset);
            offset += part.length;
          },
        }),
        {
          checkSignature: true,
          checkOverlappingEntry: true,
          ...(password ? { password } : {}),
        },
      );
      check(offset === bytes.length);
      if (image) {
        check(validPhotoImage(bytes.buffer));
        images.set(name, bytes.buffer);
      } else {
        files.set(
          name,
          new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
            bytes,
          ),
        );
      }
    }
  } finally {
    await reader.close();
  }
  function take(path: string) {
    const data = files.get(path);
    check(data !== undefined, path);
    files.delete(path);
    return data;
  }
  const manifest = index.parse(JSON.parse(take("index.json")));
  const result = manifest.days.map(({ day, entries, summary, stale }) => {
    const monthly = manifest.format !== "LifeLog-local-1";
    const prefix = monthly ? path(day) : day + "/";
    const raw = take(prefix + "原始日记.md");
    let pos = 0;
    const items = entries.map(({ at, length, offset }, i) => {
      if (i) {
        check(raw.startsWith(separator, pos));
        pos += separator.length;
      }
      if (monthly) {
        check(offset !== undefined);
        const title = heading(at, offset);
        check(raw.startsWith(title, pos));
        pos += title.length;
      }
      const text = raw.slice(pos, pos + length);
      pos += length;
      return { at, text };
    });
    check(pos === raw.length && (items.length || summary));
    const value = summary ? take(prefix + "AI总结.md") : "";
    check(!summary || value.trim());
    return content.parse({ day, entries: items, summary: value, stale });
  });
  const v6 = manifest.format === "LifeLog-local-6";
  const v5 = v6 || manifest.format === "LifeLog-local-5";
  const v4 = v5 || manifest.format === "LifeLog-local-4";
  check(v6 || (v5 ? manifest.photos?.length : !manifest.photos));
  check(v6 ? !!manifest.deletedPhotos?.length : !manifest.deletedPhotos);
  const { settings, drafts, trash } = manifest;
  check(v4 || (!settings && !drafts && !trash));
  if (drafts) check(new Set(drafts.map((d) => d.day)).size === drafts.length);
  if (trash) check(new Set(trash.map((d) => d.id)).size === trash.length);
  check(
    v4 ||
      manifest.format === "LifeLog-local-3" ||
      (!manifest.weeks && !manifest.reviews),
  );
  const weeks = (manifest.weeks ?? []).map((meta) => {
    const name = "周记/" + meta.start + ".md";
    const text = take(name);
    check(text.trim(), name);
    return { ...meta, text };
  });
  const reviews = (manifest.reviews ?? []).map((meta) => {
    const name = "总结/" + meta.id + ".md";
    const text = take(name);
    check(text.trim(), name);
    return { ...meta, text };
  });
  const photos = manifest.photos?.map((meta) => {
    const name = photoPath(meta.id);
    const image = images.get(name);
    check(image !== undefined, name);
    images.delete(name);
    return { ...meta, image };
  });
  check(!files.size && !images.size);
  return {
    records: result,
    cloud: manifest.cloud,
    ...(v4 || manifest.format === "LifeLog-local-3"
      ? {
          extras: {
            weeks,
            reviews,
            ...(v4 ? { settings, drafts, trash } : {}),
            ...(photos ? { photos } : {}),
            ...(v6 ? { deletedPhotos: manifest.deletedPhotos ?? [] } : {}),
          },
        }
      : {}),
  };
}
