import Dexie, { type Table } from "dexie";
import { z } from "zod";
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
export type Page = Content & { version: number; updated: string };
export type Draft = {
  day: string;
  base: number;
  text: string;
  index: number;
  token: string;
};
export const db = new Dexie("LifeLogLocal") as Dexie & {
  pages: Table<Page, string>;
  history: Table<Page, [string, number]>;
  drafts: Table<Draft, string>;
};
db.version(1).stores({
  pages: "day",
  history: "[day+version],day",
  drafts: "day",
});
db.version(2).upgrade(async (tx) => {
  const collapse = (p: Page) => {
    const next = oneEntry(p);
    p.entries = next.entries;
    p.stale = next.stale;
  };
  await tx.table("pages").toCollection().modify(collapse);
  await tx.table("history").toCollection().modify(collapse);
});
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
        at: p.entries[0]!.at,
        text: p.entries.map((e) => e.text).join("\n\n"),
      },
    ],
    stale: !!p.summary,
  };
}
export async function trimHistory(day: string) {
  const rows = await db.history.where("day").equals(day).reverse().toArray();
  if (rows.length > 3)
    await db.history.bulkDelete(rows.slice(3).map((p) => [p.day, p.version]));
}
async function guard(day: string, base: number, token?: string) {
  const old = await db.pages.get(day);
  if (
    (old?.version ?? 0) !== base ||
    (await db.drafts.get(day))?.token !== token
  )
    throw Error("另一个页面修改了此日期，请复制输入再刷新。");
  return old;
}
export function draft(d: Draft, previous?: string) {
  return db.transaction("rw", db.pages, db.drafts, async () => {
    await guard(d.day, d.base, previous);
    if (d.text) await db.drafts.put(d);
    else await db.drafts.delete(d.day);
  });
}
export function save(data: Content, base: number, token?: string) {
  return db.transaction("rw", db.pages, db.drafts, db.history, async () => {
    const p = oneEntry(content.parse(snapshot(data)));
    const old = await guard(p.day, base, token);
    if (old) await db.history.add(old);
    await trimHistory(p.day);
    const page = { ...p, version: base + 1, updated: new Date().toISOString() };
    await db.pages.put(page);
    await db.drafts.delete(p.day);
    return page;
  });
}
