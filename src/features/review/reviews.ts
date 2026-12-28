import { db, type Page, type Review, type Weekly } from "../../infra/db/local";
import { range } from "../../domain/dates";
import {
  type Config,
  monthPrompt,
  yearPrompt,
  allPrompt,
  request,
} from "../../infra/ai/local";
export const period = (id: string) =>
  id === "all"
    ? "全部"
    : id.slice(0, 4) +
      "年" +
      (id.length === 7 ? Number(id.slice(5)) + "月" : "");
export type Node = {
  id: string;
  days: Page[];
  children: Node[];
  saved?: Review;
  week?: Weekly;
  stale: boolean;
};
/** 周记的输入签名：本周日记原文与 AI 整理稿的任何变化都会使周记过期。 */
export function weekSource(days: Page[]) {
  return JSON.stringify([
    "daily",
    ...days.map((p) => [p.day, p.version, p.updated, p.stale]),
  ]);
}
export function build(
  id: string,
  days: Page[],
  cache: Map<string, Review>,
  weeks: Weekly[] = [],
): Node {
  const weekMap = new Map(weeks.map((w) => [w.start, w]));
  return make(id, days, days, cache, weekMap);
}
function make(
  id: string,
  days: Page[],
  allDays: Page[],
  cache: Map<string, Review>,
  weekMap: Map<string, Weekly>,
): Node {
  const groups = new Map<string, Page[]>();
  if (id.length !== 7 && id.length !== 10)
    for (const day of days) {
      const key = day.day.slice(0, id === "all" ? 4 : 7);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(day);
    }
  let children: Node[];
  if (id.length === 10) children = [];
  else if (id.length === 7)
    children = [...weekMap.values()]
      .filter((w) => {
        const end = range(w.start, "week").to;
        const month = range(id + "-01", "month");
        return end >= month.from && w.start <= month.to;
      })
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((w) => {
        const weekEnd = range(w.start, "week").to;
        const weekDays = allDays.filter(
          (p) => p.day >= w.start && p.day <= weekEnd,
        );
        const node: Node = {
          id: w.start,
          days: weekDays,
          children: [],
          week: w,
          stale: w.source !== weekSource(weekDays),
        };
        return node;
      });
  else
    children = [...groups].map(([key, items]) =>
      make(key, items, allDays, cache, weekMap),
    );
  const node = {
    id,
    days,
    children,
    saved: cache.get(id),
    week: weekMap.get(id),
  };
  return {
    ...node,
    stale: children.some((n) => n.stale) || node.saved?.source !== source(node),
  };
}
export function source(node: Omit<Node, "stale">) {
  if (node.id.length === 10) return weekSource(node.days);
  if (node.id.length === 7)
    return JSON.stringify(
      node.children.map((c) => [c.id, c.week?.updated, c.week?.text ?? ""]),
    );
  return JSON.stringify(node.children.map((n) => [n.id, n.saved?.revision]));
}
/** 返回需要生成的月/年/全部总结；周记在 Weekly 中单独生成。 */
export function plan(node: Node): Node[] {
  return [
    ...node.children.filter((c) => c.stale).flatMap(plan),
    ...(node.id.length === 10 ? [] : [node]),
  ];
}
export function usable(page: Page) {
  return !page.stale && !!page.summary.trim();
}
export async function generate(
  node: Node,
  config: Config,
  signal: AbortSignal,
  complete = request,
) {
  const { id, children } = node;
  const month = id.length === 7,
    year = id.length === 4;
  const prompt = month
    ? (config.monthPrompt ?? monthPrompt).replaceAll("{年月}", period(id))
    : year
      ? (config.yearPrompt ?? yearPrompt).replaceAll("{年份}", id)
      : (config.allPrompt ?? allPrompt);
  const entries = month
    ? children
        .filter((c) => c.week?.text.trim())
        .map((c) => c.id + " 起一周\n" + c.week!.text)
    : children.map((c) => period(c.id) + "\n" + c.saved!.text);
  if (!entries.length)
    throw Error(month ? "请先生成或更新周记。" : "请先生成或更新下级总结。");
  const text = await complete({ ...config, prompt }, signal, {
    day: id,
    entries,
    source: month ? "周记" : year ? "月总结" : "年总结",
  });
  signal.throwIfAborted();
  const saved = {
    id,
    text,
    revision: crypto.randomUUID(),
    generatedAt: Date.now(),
    source: source(node),
  };
  await db.transaction("rw", db.reviews, async () => {
    const current = await db.reviews.get(id);
    if (current?.revision !== node.saved?.revision)
      throw Error("总结已在其他位置修改，请重新打开。");
    await db.reviews.put(saved);
  });
  node.saved = saved;
}
