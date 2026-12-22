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
export type Page = Content & {
  version: number;
  bodyVersion?: number;
  updated: string;
};
export type Draft = {
  day: string;
  base: number;
  text: string;
  index?: number;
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
db.version(3).stores({ pages: "day,updated" });
db.version(4).upgrade(async (tx) => {
  const pages = tx.table("pages") as Table<Page, string>;
  const history = tx.table("history") as Table<Page, [string, number]>;
  for (const day of await pages.toCollection().primaryKeys()) {
    const current = await pages.get(day);
    const rows = await history.where("day").equals(day).sortBy("version");
    const chain = [
      ...rows.map((rec) => ({ rec, current: false })),
      ...(current ? [{ rec: current, current: true }] : []),
    ].sort((a, b) => a.rec.version - b.rec.version);
    const kept: typeof chain = [];
    for (const item of chain) {
      while (
        kept.length &&
        bodyOf(kept[kept.length - 1]!.rec) === bodyOf(item.rec)
      )
        kept.pop();
      kept.push(item);
    }
    let oldHistory = kept.filter((item) => !item.current).length;
    const final = kept.filter((item) => {
      if (item.current || oldHistory <= 3) return true;
      oldHistory--;
      return false;
    });
    const keptVersions = new Set(
      final.filter((item) => !item.current).map((item) => item.rec.version),
    );
    for (const row of rows)
      if (!keptVersions.has(row.version))
        await history.delete([day, row.version]);
    for (const [i, item] of final.entries()) {
      if (item.current) await pages.update(day, { bodyVersion: i + 1 });
      else
        await history.update([day, item.rec.version], { bodyVersion: i + 1 });
    }
  }
});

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
  return {
    first: first ? Date.parse(first.updated) : 0,
    last: last ? Date.parse(last.updated) : 0,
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
// Every write advances the concurrency token. Only body edits advance visible history.
export function nextPage(data: Content, old?: Page): Page {
  return {
    ...data,
    version: (old?.version ?? 0) + 1,
    bodyVersion:
      (old?.bodyVersion ?? old?.version ?? 0) +
      (!old || bodyOf(old) !== bodyOf(data) ? 1 : 0),
    updated: new Date().toISOString(),
  };
}
export function save(data: Content, base: number, token?: string) {
  return db.transaction("rw", db.pages, db.drafts, db.history, async () => {
    const p = oneEntry(content.parse(snapshot(data)));
    const old = await guard(p.day, base, token);
    const page = nextPage(p, old);
    if (old && bodyOf(old) !== bodyOf(p)) {
      await db.history.add(old);
      await trimHistory(p.day);
    }
    await db.pages.put(page);
    await db.drafts.delete(p.day);
    return page;
  });
}
