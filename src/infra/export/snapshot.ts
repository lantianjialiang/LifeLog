import { db, snapshot, type Content } from "../db/local";
import { range } from "../../domain/dates";
import { weekSource } from "../../features/review/reviews";
import type { Extras } from "./schema";
import type { CloudSettings } from "./archive";

type BackupPayload = {
  records: Content[];
  extras: Extras;
  cloud?: CloudSettings;
};

/**
 * 读出数据库的一致快照。手动导出和升级前自动备份共用这一份逻辑，
 * 避免两条路径读到的数据不一样。
 */
export async function collectBackup(): Promise<Omit<BackupPayload, "cloud">> {
  const exported = Date.now();
  const { days, weeks, reviews, drafts, trash, photos, deleted } =
    await db.transaction(
      "r",
      [
        db.pages,
        db.weeks,
        db.reviews,
        db.drafts,
        db.trash,
        db.photos,
        db.photoDeletions,
      ],
      async () => ({
        days: (await db.pages.toArray()).filter(
          (p) => p.entries.length || p.summary,
        ),
        weeks: await db.weeks.toArray(),
        reviews: await db.reviews.toArray(),
        drafts: await db.drafts.toArray(),
        trash: await db.trash.where("expires").above(exported).toArray(),
        photos: await db.photos.toArray(),
        deleted: await db.photoDeletions.toArray(),
      }),
    );
  return {
    records: days.map(snapshot),
    extras: {
      weeks: weeks.map((week) => {
        const end = range(week.start, "week").to;
        const records = days.filter(
          (p) => p.entries.length && p.day >= week.start && p.day <= end,
        );
        // 周记对应的日期写进来源，导入时才知道该覆盖哪几天。
        return week.source === weekSource(records)
          ? {
              ...week,
              source: "zip:" + JSON.stringify(records.map((p) => p.day)),
            }
          : week;
      }),
      reviews: reviews.map((review) => {
        // 月度总结带上它覆盖的日期，导入时按本机原文重新算来源。
        if (review.id.length !== 7) return review;
        const covered = days
          .filter((p) => p.entries.length && p.day.startsWith(review.id))
          .map((p) => p.day);
        return { ...review, source: "zip:" + JSON.stringify(covered) };
      }),
      drafts,
      trash,
      photos,
      deletedPhotos: deleted.map((one) => one.id),
    },
  };
}

/** 打包成 ZIP。zip.js 保持按需加载，不进首屏包。 */
export async function buildBackup(payload: BackupPayload, password?: string) {
  const { pack } = await import("./archive");
  const report: { skippedPhotos?: number } = {};
  const blob = await pack(
    payload.records,
    payload.cloud,
    payload.extras,
    password || undefined,
    report,
  );
  return { blob, skippedPhotos: report.skippedPhotos ?? 0 };
}
