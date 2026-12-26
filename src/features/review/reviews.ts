import { db, type Page, type Review } from "../../infra/db/local";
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
export function build(
  id: string,
  days: Page[],
  cache: Map<string, Review>,
): Node {
  const groups = new Map<string, Page[]>();
  if (id.length !== 7)
    for (const day of days) {
      const key = day.day.slice(0, id === "all" ? 4 : 7);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(day);
    }
  const children = [...groups].map(([key, items]) => build(key, items, cache));
  const node = { id, days, children, saved: cache.get(id) };
  return {
    ...node,
    stale: children.some((n) => n.stale) || node.saved?.source !== source(node),
  };
}
type Node = {
  id: string;
  days: Page[];
  children: Node[];
  saved: Review | undefined;
  stale: boolean;
};
export function source(node: Omit<Node, "stale">) {
  return JSON.stringify(
    node.id.length === 7
      ? ["daily", ...node.days.map((p) => [p.day, p.version, p.updated])]
      : node.children.map((n) => [n.id, n.saved?.revision]),
  );
}
export function plan(node: Node): Node[] {
  return [...node.children.filter((c) => c.stale).flatMap(plan), node];
}
export function usable(page: Page) {
  return !page.stale && !!page.summary.trim();
}
export async function generate(
  node: Node,
  config: Config,
  signal: AbortSignal,
) {
  const { id, days, children } = node;
  const month = id.length === 7,
    year = id.length === 4;
  const prompt = month
    ? (config.monthPrompt ?? monthPrompt).replaceAll("{年月}", period(id))
    : year
      ? (config.yearPrompt ?? yearPrompt).replaceAll("{年份}", id)
      : (config.allPrompt ?? allPrompt);
  const entries = !month
    ? children.map((c) => period(c.id) + "\n" + c.saved!.text)
    : days.filter(usable).map((p) => p.day + "\n" + p.summary);
  if (!entries.length) throw Error("请先生成或更新每日 AI 整理稿。");
  const text = await request({ ...config, prompt }, signal, {
    day: id,
    entries,
    source: month ? "每日 AI 整理稿" : year ? "月总结" : "年总结",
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
