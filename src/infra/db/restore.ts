import { build, source, weekSource } from "../../features/review/reviews";
import { range } from "../../domain/dates";
import type { Extras } from "../export/schema";
import {
  db,
  nextPage,
  oneEntry,
  snapshot,
  type Content,
  type Page,
  type Photo,
} from "./local";
export type Choice = "local" | "incoming" | "both";
type Conflict = { local: Page; incoming: Content };
/** 云端已删除、本机还留着的一天。 */
export type RemoteDeletion = { day: string; local: Content; version: number };
export type Preview = {
  fresh: Content[];
  conflicts: Conflict[];
  drafts: string[];
  identical: number;
  skippedPhotos?: number;
  extras?: Extras;
  reviewPages?: Content[];
  deleted?: RemoteDeletion[];
  /** 用户明确同意覆盖的周记和总结。其它同名记录一律保留本机的。 */
  replace?: { weeks?: string[]; reviews?: string[] };
};
async function newPhotos(photos: Photo[]) {
  const ids = photos.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) throw Error("照片重复");
  const [existing, deleted] = await Promise.all([
    db.photos.where(":id").anyOf(ids).primaryKeys(),
    db.photoDeletions.where(":id").anyOf(ids).primaryKeys(),
  ]);
  const blocked = new Set([...existing, ...deleted]);
  return photos.filter(({ id }) => !blocked.has(id));
}

export async function inspectImport(
  records: Content[],
  extras?: Extras,
): Promise<Preview> {
  const items = records.map(oneEntry);
  return db.transaction(
    "r",
    [
      db.pages,
      db.drafts,
      db.weeks,
      db.reviews,
      db.trash,
      db.photos,
      db.photoDeletions,
    ],
    async () => {
      const ids = items.map((p) => p.day);
      if (new Set(ids).size !== ids.length) throw Error("日期重复");
      if (extras) {
        if (
          new Set(extras.weeks.map((week) => week.start)).size !==
          extras.weeks.length
        )
          throw Error("周记重复");
        if (
          new Set(extras.reviews.map((review) => review.id)).size !==
          extras.reviews.length
        )
          throw Error("总结重复");
        if (
          new Set((extras.drafts ?? []).map((draft) => draft.day)).size !==
          (extras.drafts ?? []).length
        )
          throw Error("草稿重复");
      }
      const existing = await db.pages.bulkGet(ids),
        drafts = await db.drafts.bulkGet(ids);
      const [weeks, reviews] = extras
        ? await Promise.all([
            db.weeks.bulkGet(extras.weeks.map((p) => p.start)),
            db.reviews.bulkGet(extras.reviews.map((p) => p.id)),
          ])
        : [[], []];
      const additions: Extras | undefined = extras && {
        ...extras,
        weeks: extras.weeks.filter((_, i) => !weeks[i]),
        reviews: extras.reviews.filter((_, i) => !reviews[i]),
      };
      if (additions?.photos) {
        const gone = new Set(extras?.deletedPhotos ?? []);
        additions.photos = (await newPhotos(additions.photos)).filter(
          (photo) => !gone.has(photo.id),
        );
      }
      const result: Preview = {
        extras: additions,
        reviewPages: items,
        fresh: [],
        conflicts: [],
        identical: 0,
        drafts: [],
      };
      if (extras?.photos && additions?.photos)
        result.skippedPhotos = extras.photos.length - additions.photos.length;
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
      if (additions?.drafts) {
        const keys = additions.drafts.map((d) => d.day);
        const pages = await db.pages.bulkGet(keys),
          saved = await db.drafts.bulkGet(keys);
        const archived = new Map(items.map((p) => [p.day, p]));
        additions.drafts = additions.drafts.filter(
          (d, i) =>
            !saved[i] &&
            (!pages[i] ||
              JSON.stringify(snapshot(pages[i]!)) ===
                JSON.stringify(archived.get(d.day))),
        );
      }
      if (additions?.trash) {
        const saved = await db.trash.bulkGet(additions.trash.map((d) => d.id));
        const drafts = await db.drafts.toCollection().primaryKeys();
        const blocked = new Set(drafts);
        additions.trash = additions.trash.filter((d, i) => {
          if (saved[i] || d.expires <= Date.now()) return false;
          // 当天有草稿时导入会挡住恢复，先跳过并说明。
          if (blocked.has(d.page.day)) {
            result.drafts.push(d.page.day);
            return false;
          }
          return true;
        });
      }
      result.drafts = [...new Set(result.drafts)];
      return result;
    },
  );
}
function combine(local: Content, incoming: Content): Content {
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
    [
      db.pages,
      db.drafts,
      db.weeks,
      db.reviews,
      db.trash,
      db.photos,
      db.photoDeletions,
    ],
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
      for (const item of plan.deleted ?? []) {
        if (choices[item.day] !== "incoming") continue;
        const page = await db.pages.get(item.day);
        if (!page) continue;
        // 预览之后本地又变了就让整次同步重来，不要静默丢掉这次删除。
        if (page.version !== item.version)
          throw Error("本地记录已变化，请重新同步。");
        await db.trash.add({
          id: crypto.randomUUID(),
          page,
          expires: Date.now() + 30 * 86400000,
        });
        await db.pages.delete(item.day);
        await db.drafts.delete(item.day);
      }
      if (plan.extras) {
        // 归档里记着已删除的照片，导入后不要把它们复活。
        const deletedIds = new Set(plan.extras.deletedPhotos ?? []);
        if (deletedIds.size)
          await db.photoDeletions.bulkPut(
            [...deletedIds].map((id) => ({ id, updated: Date.now() })),
          );
        if (plan.extras.photos?.length) {
          const wanted = plan.extras.photos.filter(
            (photo) => !deletedIds.has(photo.id),
          );
          const photos = await newPhotos(wanted);
          if (photos.length !== wanted.length)
            throw Error("照片已变化，请重新选择文件");
          await db.photos.bulkAdd(photos);
        }
        const localPages = (await db.pages.toArray()).filter(
          (p) => p.entries.length,
        );
        const archived = new Map(
          (plan.reviewPages ?? []).map((p) => [p.day, p]),
        );
        // 预览之后本机可能已经写入了同一周，那一份不能被静默覆盖；
        // 用户明确同意覆盖的除外。
        const replaceWeeks = new Set(plan.replace?.weeks ?? []);
        const weekStarts = plan.extras.weeks.map((week) => week.start);
        const takenWeeks = await db.weeks.bulkGet(weekStarts);
        await db.weeks.bulkPut(
          plan.extras.weeks
            .filter((week, i) => !takenWeeks[i] || replaceWeeks.has(week.start))
            .map((week) => {
              if (!week.source?.startsWith("zip:")) return week;
              const days = week.source.slice(4);
              const end = range(week.start, "week").to;
              const pages = localPages.filter(
                (p) => p.day >= week.start && p.day <= end,
              );
              const same =
                JSON.stringify(pages.map((p) => p.day)) === days &&
                pages.every(
                  (p) =>
                    JSON.stringify(snapshot(p)) ===
                    JSON.stringify(archived.get(p.day)),
                );
              return { ...week, source: same ? weekSource(pages) : "" };
            }),
        );
        if (plan.extras.drafts?.length) {
          const days = plan.extras.drafts.map((d) => d.day);
          const pages = await db.pages.bulkGet(days);
          const taken = await db.drafts.bulkGet(days);
          // 本机草稿优先：预览之后新写的草稿让整次导入重来。
          if (taken.some(Boolean)) throw Error("本机已有草稿，请重新选择文件");
          await db.drafts.bulkAdd(
            plan.extras.drafts.map(({ day, text, index }, i) => {
              const page = pages[i];
              const freshId = crypto.randomUUID();
              if (
                JSON.stringify(page && snapshot(page)) !==
                JSON.stringify(archived.get(day))
              )
                throw Error("草稿对应的原文已变化");
              return {
                day,
                text,
                index,
                base: page?.version ?? 0,
                token: freshId,
              };
            }),
          );
        }
        if (plan.extras.trash?.length) {
          const ids = plan.extras.trash.map((d) => d.id);
          const taken = await db.trash.bulkGet(ids);
          if (taken.some(Boolean))
            throw Error("最近删除已变化，请重新选择文件");
          if (plan.extras.trash.some((d) => d.expires <= Date.now()))
            throw Error("最近删除已过期");
          await db.trash.bulkAdd(plan.extras.trash);
        }
        const reviews = new Map(
          (await db.reviews.toArray()).map((p) => [p.id, p]),
        );
        const weeks = await db.weeks.toArray();
        const replaceReviews = new Set(plan.replace?.reviews ?? []);
        const reviewIds = plan.extras.reviews.map((review) => review.id);
        const takenReviews = await db.reviews.bulkGet(reviewIds);
        for (const [index, review] of plan.extras.reviews.entries()) {
          // 本机已有同一份总结时保留本机的；用户同意覆盖的除外。
          if (takenReviews[index] && !replaceReviews.has(review.id)) continue;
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
              source: same
                ? source(build(review.id, pages, reviews, weeks))
                : "",
            };
          }
          await db.reviews.put(incoming);
        }
      }
      return changes.length;
    },
  );
}
