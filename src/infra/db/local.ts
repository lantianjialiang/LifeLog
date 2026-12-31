import Dexie, { type Table } from "dexie";
import { z } from "zod";
import { t } from "../../app/language";
export const content = z.strictObject({
  day: z.iso.date(),
  entries: z.array(
    z.strictObject({
      at: z.iso.datetime(),
      text: z.string().refine((s) => !!s.trim()),
    }),
  ),
  summary: z.string(),
  stale: z.boolean(),
});
export type Content = z.infer<typeof content>;
export type Page = Content & {
  version: number;
  updated: string;
};
export type Draft = {
  day: string;
  base: number;
  text: string;
  index?: number;
  token: string;
};
export type Review = {
  id: string;
  text: string;
  source: string;
  revision: string;
  generatedAt?: number;
};
export type Weekly = {
  start: string;
  text: string;
  updated: string;
  source?: string;
};
export type Deleted = {
  id: string;
  page: Page;
  expires: number;
};
export type Photo = {
  id: string;
  day: string;
  added: number;
  updated?: number;
  image: ArrayBuffer;
  title: string;
  description: string;
};
export type PhotoDeletion = {
  id: string;
  updated: number;
};
export const db = new Dexie("LifeLogLocal") as Dexie & {
  weeks: Table<Weekly, string>;
  reviews: Table<Review, string>;
  trash: Table<Deleted, string>;
  pages: Table<Page, string>;
  drafts: Table<Draft, string>;
  photos: Table<Photo, string>;
  photoDeletions: Table<PhotoDeletion, string>;
};
db.version(1).stores({
  pages: "day",
  drafts: "day",
});
db.version(2).upgrade(async (tx) => {
  const collapse = (p: Page) => {
    const next = oneEntry(p);
    p.entries = next.entries;
    p.stale = next.stale;
  };
  await tx.table("pages").toCollection().modify(collapse);
});
db.version(3).stores({ pages: "day,updated" });
db.version(5).stores({ reviews: "id", trash: "id,expires" });
// Remove retired snapshots from existing installations, including deleted pages.
db.version(6)
  .stores({ history: null })
  .upgrade(async (tx) => {
    await tx.table("pages").toCollection().modify({ bodyVersion: undefined });
    await tx
      .table("trash")
      .toCollection()
      .modify({ history: undefined, "page.bodyVersion": undefined });
  });
db.version(7).stores({ weeks: "start" });
db.version(8).stores({ photos: "id,day", excerpts: "id,added" });
db.version(9).stores({ photos: "id,day,added,updated", photoDeletions: "id" });
export const bodyOf = (p: Content) => p.entries[0]?.text ?? "";
export function withBody(p: Content, text: string): Content {
  const at = p.entries[0]?.at ?? new Date().toISOString();
  return { ...p, entries: text ? [{ text, at }] : [], stale: !!p.summary };
}

export function monthPages(month: string) {
  return db.pages
    .where("day")
    .startsWith(month + "-")
    .toArray();
}

export async function backupDates() {
  const records = () =>
    db.pages
      .orderBy("updated")
      .filter((p) => !!(p.entries.length || p.summary));
  const first = await records().first();
  const last = await records().reverse().first();
  const photoDates = await Promise.all([
    db.photos.orderBy("added").limit(1).keys(),
    db.photos.orderBy("added").reverse().limit(1).keys(),
    db.photos.orderBy("updated").reverse().limit(1).keys(),
  ]);
  const times = [
    ...(await db.weeks.toArray()).map((p) => Date.parse(p.updated)),
    ...(await db.reviews.toArray()).map((p) => p.generatedAt ?? 0),
    ...[first, last].flatMap((p) => (p ? [Date.parse(p.updated)] : [])),
    ...photoDates.flat().map(Number),
  ].filter((n) => n > 0);
  return {
    first: times.length ? Math.min(...times) : 0,
    last: times.length ? Math.max(...times) : 0,
  };
}

export const blank = (day: string): Content => ({
  day,
  entries: [],
  summary: "",
  stale: false,
});
export function snapshot(p: Content): Content {
  return { day: p.day, entries: p.entries, summary: p.summary, stale: p.stale };
}
export function oneEntry(p: Content): Content {
  if (p.entries.length <= 1) return p;
  return {
    ...p,
    entries: [
      {
        // 正文按时间顺序拼接，时间戳取最后一次修改。
        at: p.entries[p.entries.length - 1]!.at,
        text: p.entries.map((e) => e.text).join("\n\n"),
      },
    ],
    stale: !!p.summary,
  };
}
async function guard(day: string, base: number, token?: string) {
  const old = await db.pages.get(day);
  if (
    (old?.version ?? 0) !== base ||
    (await db.drafts.get(day))?.token !== token
  )
    throw Error(
      t(
        "另一个页面修改了此日期，请复制输入再刷新。",
        "Another tab changed this date. Copy your text and refresh.",
      ),
    );
  return old;
}
export function draft(d: Draft, previous?: string) {
  return db.transaction("rw", db.pages, db.drafts, async () => {
    await guard(d.day, d.base, previous);
    if (d.text) await db.drafts.put(d);
    else await db.drafts.delete(d.day);
  });
}
export function nextPage(data: Content, old?: Page): Page {
  return {
    ...data,
    version: (old?.version ?? 0) + 1,
    updated: new Date().toISOString(),
  };
}
export function save(data: Content, base: number, token?: string) {
  return db.transaction("rw", db.pages, db.drafts, async () => {
    const p = oneEntry(content.parse(snapshot(data)));
    const old = await guard(p.day, base, token);
    const page = nextPage(p, old);
    await db.pages.put(page);
    await db.drafts.delete(p.day);
    return page;
  });
}

export function discard(page: Page) {
  return db.transaction("rw", [db.pages, db.trash, db.drafts], async () => {
    const day = page.day;
    const current = await db.pages.get(day);
    if (!current || current.version !== page.version)
      throw Error(
        t(
          "日记已变化，请刷新后重试。",
          "The entry changed. Refresh and try again.",
        ),
      );
    await db.trash.add({
      id: crypto.randomUUID(),
      page: current,
      expires: Date.now() + 30 * 86400000,
    });
    await db.pages.delete(day);
    // 同一天的草稿一起清掉，否则恢复时会被草稿挡住。
    await db.drafts.delete(day);
  });
}
export function recover(id: string) {
  return db.transaction("rw", [db.pages, db.trash, db.drafts], async () => {
    const item = await db.trash.get(id);
    if (!item || item.expires <= Date.now())
      throw Error(t("已过期", "This deleted entry has expired."));
    const { page } = item;
    if ((await db.pages.get(page.day)) || (await db.drafts.get(page.day)))
      throw Error(
        t(
          "当天已有日记或草稿，请先处理以免覆盖。",
          "This day already has an entry or draft. Resolve it first to avoid overwriting.",
        ),
      );
    await db.pages.add({
      ...page,
      version: page.version + 1,
      updated: new Date().toISOString(),
    });
    await db.trash.delete(id);
  });
}
export function purge() {
  return db.trash.where("expires").belowOrEqual(Date.now()).delete();
}
