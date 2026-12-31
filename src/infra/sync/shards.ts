import { z } from "zod";
import {
  content,
  db,
  snapshot,
  type Content,
  type Deleted,
  type Draft,
  type Review,
  type Weekly,
} from "../db/local";
import {
  draftSchema,
  settingsSchema,
  trashSchema,
  type BackupSettings,
  type Extras,
} from "../export/schema";

export const format = "lifelog-sync-1";

const weekSchema = z.strictObject({
  start: z.iso.date(),
  text: z.string(),
  updated: z.iso.datetime(),
  source: z.string().optional(),
});

const reviewSchema = z.strictObject({
  id: z.string().min(1),
  text: z.string(),
  source: z.string(),
  revision: z.string().min(1),
  generatedAt: z.number().finite().nonnegative().optional(),
});

const shardSchema = z.strictObject({
  format: z.literal(format),
  updated: z.iso.datetime(),
  days: z.array(content).optional(),
  weeks: z.array(weekSchema).optional(),
  reviews: z.array(reviewSchema).optional(),
  drafts: z.array(draftSchema).optional(),
  trash: z.array(trashSchema).optional(),
  settings: settingsSchema.optional(),
});

export type Shard = {
  key: string;
  days: Content[];
  weeks: Weekly[];
  reviews: Review[];
  drafts: Draft[];
  trash: Deleted[];
  settings?: BackupSettings;
};

export function keyOf(name: string) {
  return name.endsWith(".json") ? name.slice(0, -5) : name;
}

export function fileOf(key: string) {
  return key + ".json";
}

/** 周记按开始日期归月，月度总结同月，年度和全部总结单独成文件。 */
export function reviewKey(id: string) {
  if (id === "all") return "reviews-all";
  return id.length === 4 ? "reviews-" + id : id;
}

function empty(key: string): Shard {
  return { key, days: [], weeks: [], reviews: [], drafts: [], trash: [] };
}

/** 把本地数据库整理成按月分片的数据。 */
export async function localShards(settings?: BackupSettings): Promise<Shard[]> {
  // 一个事务里读完，和导出走同一套快照，避免读到半旧半新的数据。
  const [pages, weeks, reviews, drafts, trash] = await db.transaction(
    "r",
    [db.pages, db.weeks, db.reviews, db.drafts, db.trash],
    async () =>
      Promise.all([
        db.pages.toArray(),
        db.weeks.toArray(),
        db.reviews.toArray(),
        db.drafts.toArray(),
        db.trash.toArray(),
      ]),
  );
  const map = new Map<string, Shard>();
  const bucket = (key: string) => {
    const found = map.get(key);
    if (found) return found;
    const shard = empty(key);
    map.set(key, shard);
    return shard;
  };
  for (const page of pages) {
    if (!page.entries.length && !page.summary) continue;
    bucket(page.day.slice(0, 7)).days.push(snapshot(page));
  }
  for (const week of weeks) bucket(week.start.slice(0, 7)).weeks.push(week);
  for (const review of reviews)
    bucket(reviewKey(review.id)).reviews.push(review);
  // 草稿令牌只在本机有效，同步时不带出去，导入时重新生成。
  for (const draft of drafts)
    bucket(draft.day.slice(0, 7)).drafts.push({ ...draft, token: "" });
  for (const item of trash) bucket(item.page.day.slice(0, 7)).trash.push(item);
  const shards = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
  if (settings) shards.push({ ...empty("settings"), settings });
  return shards;
}

/** 分片的稳定内容，用于判断是否需要上传；不含写入时间。 */
export function body(shard: Shard) {
  return {
    days: shard.days.length ? shard.days : undefined,
    weeks: shard.weeks.length ? shard.weeks : undefined,
    reviews: shard.reviews.length ? shard.reviews : undefined,
    drafts: shard.drafts.length ? shard.drafts : undefined,
    trash: shard.trash.length ? shard.trash : undefined,
    settings: shard.settings,
  };
}

export function serialize(shard: Shard) {
  return JSON.stringify({
    format,
    updated: new Date().toISOString(),
    ...body(shard),
  });
}

export async function digest(shard: Shard) {
  const bytes = new TextEncoder().encode(JSON.stringify(body(shard)));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** 解析远端分片；格式不符时直接拒绝，不做任何猜测。 */
export function parse(key: string, raw: string): Shard {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("远端文件不是有效的 JSON");
  }
  const data = shardSchema.safeParse(value);
  if (!data.success) throw new Error("远端文件不是 LifeLog 同步数据");
  return {
    key,
    days: data.data.days ?? [],
    weeks: data.data.weeks ?? [],
    reviews: data.data.reviews ?? [],
    drafts: data.data.drafts ?? [],
    trash: data.data.trash ?? [],
    settings: data.data.settings,
  };
}

/** 把多个分片合并成导入预览需要的记录和附加数据。 */
export function assemble(shards: Shard[]) {
  const records: Content[] = [];
  const weeks: Weekly[] = [];
  const reviews: Review[] = [];
  const drafts: Draft[] = [];
  const trash: Deleted[] = [];
  let settings: BackupSettings | undefined;
  for (const shard of shards) {
    records.push(...shard.days);
    weeks.push(...shard.weeks);
    reviews.push(...shard.reviews);
    drafts.push(...shard.drafts);
    trash.push(...shard.trash);
    if (shard.settings) settings = shard.settings;
  }
  const extras: Extras = { weeks, reviews };
  if (drafts.length) extras.drafts = drafts;
  if (trash.length) extras.trash = trash;
  if (settings) extras.settings = settings;
  return { records, extras };
}
