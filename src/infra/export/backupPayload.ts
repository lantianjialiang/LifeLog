import {
  snapshot,
  type Deleted,
  type Draft,
  type Page,
  type Photo,
  type PhotoDeletion,
  type Review,
  type Weekly,
} from "../db/local";
import { range } from "../../domain/dates";
import { weekSource } from "../../features/review/reviews";
import type { BackupPayload } from "./archive";

type BackupRows = {
  days: Page[];
  weeks: Weekly[];
  reviews: Review[];
  drafts: Draft[];
  trash: Deleted[];
  photos: Photo[];
  deleted: PhotoDeletion[];
};

/** Normalize the same database rows for regular and emergency exports. */
export function backupPayload(
  rows: BackupRows,
  month?: string,
): Omit<BackupPayload, "cloud"> {
  const inMonth = (day: string) => !month || day.startsWith(month + "-");
  const days = rows.days.filter((page) => page.entries.length || page.summary);
  return {
    records: days.filter((page) => inMonth(page.day)).map(snapshot),
    extras: {
      weeks: rows.weeks
        .filter((week) => inMonth(week.start))
        .map((week) => {
          const end = range(week.start, "week").to;
          const records = days.filter(
            (page) =>
              page.entries.length && page.day >= week.start && page.day <= end,
          );
          // Import can rebind a summary to the original pages if they match.
          return week.source === weekSource(records)
            ? {
                ...week,
                source:
                  "zip:" + JSON.stringify(records.map((page) => page.day)),
              }
            : week;
        }),
      reviews: rows.reviews
        .filter((review) => !month || review.id === month)
        .map((review) => {
          if (review.id.length !== 7) return review;
          const covered = days
            .filter(
              (page) => page.entries.length && page.day.startsWith(review.id),
            )
            .map((page) => page.day);
          return { ...review, source: "zip:" + JSON.stringify(covered) };
        }),
      drafts: rows.drafts.filter((draft) => inMonth(draft.day)),
      trash: rows.trash.filter((item) => inMonth(item.page.day)),
      photos: rows.photos.filter((photo) => inMonth(photo.day)),
      deletedPhotos: month ? undefined : rows.deleted.map((item) => item.id),
    },
  };
}
