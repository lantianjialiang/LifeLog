import { db } from "../db/local";
import type { BackupPayload } from "./archive";
import { backupPayload } from "./backupPayload";

/**
 * 读出数据库的一致快照。手动导出和升级前自动备份共用这一份逻辑，
 * 避免两条路径读到的数据不一样。
 */
export async function collectBackup(
  month?: string,
): Promise<Omit<BackupPayload, "cloud">> {
  const exported = Date.now();
  const rows = await db.transaction(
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
      days: await db.pages.toArray(),
      weeks: await db.weeks.toArray(),
      reviews: await db.reviews.toArray(),
      drafts: await db.drafts.toArray(),
      trash: await db.trash.where("expires").above(exported).toArray(),
      photos: month
        ? await db.photos
            .where("day")
            .startsWith(month + "-")
            .toArray()
        : await db.photos.toArray(),
      deleted: month ? [] : await db.photoDeletions.toArray(),
    }),
  );
  return backupPayload(rows, month);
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
