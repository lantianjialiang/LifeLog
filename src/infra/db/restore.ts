import { build, source } from "../../features/review/reviews";
import type { Extras } from "../export/archive";
import {
  db,
  nextPage,
  oneEntry,
  snapshot,
  type Content,
  type Page,
} from "./local";
export type Choice = "local" | "incoming" | "both";
export type Conflict = { local: Page; incoming: Content };
export type Preview = {
  fresh: Content[];
  conflicts: Conflict[];
  drafts: string[];
  identical: number;
  extras?: Extras;
  reviewPages?: Content[];
};
export async function inspectImport(
  records: Content[],
  extras?: Extras,
): Promise<Preview> {
  const items = records.map(oneEntry);
  return db.transaction(
    "r",
    [db.pages, db.drafts, db.weeks, db.reviews],
    async () => {
      const ids = items.map((p) => p.day);
      if (new Set(ids).size !== ids.length) throw Error("日期重复");
      const existing = await db.pages.bulkGet(ids),
        drafts = await db.drafts.bulkGet(ids);
      const [weeks, reviews] = extras
        ? await Promise.all([
            db.weeks.bulkGet(extras.weeks.map((p) => p.start)),
            db.reviews.bulkGet(extras.reviews.map((p) => p.id)),
          ])
        : [[], []];
      const additions = extras && {
        weeks: extras.weeks.filter((_, i) => !weeks[i]),
        reviews: extras.reviews.filter((_, i) => !reviews[i]),
      };
      const result: Preview = {
        extras: additions,
        reviewPages: items,
        fresh: [],
        conflicts: [],
        identical: 0,
        drafts: [],
      };
      items.forEach((incoming, i) => {
        const local = existing[i];
        if (
          local &&
          JSON.stringify(snapshot(local)) === JSON.stringify(incoming)
        )
          result.identical++;
        else if (drafts[i]) result.drafts.push(incoming.day);
        else if (local) result.conflicts.push({ local, incoming });
        else result.fresh.push(incoming);
      });
      return result;
    },
  );
}
export function combine(local: Content, incoming: Content): Content {
  const entries = local.entries.slice();
  const seen = new Map<string, number>();
  for (const e of entries) {
    const key = JSON.stringify(e);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const e of incoming.entries) {
    const key = JSON.stringify(e),
      left = seen.get(key) ?? 0;
    if (left) seen.set(key, left - 1);
    else entries.push(e);
  }
  entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const summaries = local.summary.split("\n\n---\n\n");
  const summary = !local.summary
    ? incoming.summary
    : !incoming.summary ||
        local.summary === incoming.summary ||
        summaries.includes(incoming.summary)
      ? local.summary
      : local.summary + "\n\n---\n\n" + incoming.summary;
  return { day: local.day, entries, summary, stale: !!summary };
}
export function restore(plan: Preview, choices: Record<string, Choice>) {
  return db.transaction(
    "rw",
    [db.pages, db.drafts, db.weeks, db.reviews],
    async () => {
      const changes = plan.fresh.map((p) => ({
        data: oneEntry(p),
        version: 0,
      }));
      for (const { local, incoming } of plan.conflicts) {
        const choice = choices[local.day];
        if (choice === "local") continue;
        if (choice !== "both" && choice !== "incoming")
          throw Error("请先处理冲突");
        changes.push({
          data: oneEntry(
            choice === "both" ? combine(local, incoming) : incoming,
          ),
          version: local.version,
        });
      }
      const ids = changes.map((c) => c.data.day);
      const old = await db.pages.bulkGet(ids),
        drafts = await db.drafts.bulkGet(ids);
      if (
        changes.some(
          (c, i) => drafts[i] || (old[i]?.version ?? 0) !== c.version,
        )
      )
        throw Error("数据已变化，请重新选择文件");
      await db.pages.bulkPut(
        changes.map(({ data }, i) => nextPage(data, old[i])),
      );
      if (plan.extras) {
        await db.weeks.bulkAdd(plan.extras.weeks);
        const localPages = (await db.pages.toArray()).filter(
          (p) => p.entries.length,
        );
        const archived = new Map(
          (plan.reviewPages ?? []).map((p) => [p.day, p]),
        );
        const reviews = new Map(
          (await db.reviews.toArray()).map((p) => [p.id, p]),
        );
        for (const review of plan.extras.reviews) {
          let incoming = review;
          if (review.id.length === 7 && review.source.startsWith("zip:")) {
            const pages = localPages.filter((p) => p.day.startsWith(review.id));
            const days = review.source.slice(4);
            const same =
              JSON.stringify(pages.map((p) => p.day)) === days &&
              pages.every(
                (p) =>
                  JSON.stringify(snapshot(p)) ===
                  JSON.stringify(archived.get(p.day)),
              );
            incoming = {
              ...review,
              source: same ? source(build(review.id, pages, reviews)) : "",
            };
          }
          await db.reviews.add(incoming);
        }
      }
      return changes.length;
    },
  );
}
