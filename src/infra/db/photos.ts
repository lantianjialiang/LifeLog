import { z } from "zod";
import { shiftDay } from "../../domain/dates";
import { db } from "./local";

export const maxPhotoBytes = 8 * 1024 * 1024;

/** Count photos for a visible date range without using an index cursor. */
export function photoCounts(first: string, days: number) {
  return db.transaction("r", db.photos, async () => {
    const counts = await Promise.all(
      Array.from({ length: days }, async (_, i) => {
        const day = shiftDay(first, i);
        return [day, await db.photos.where("day").equals(day).count()] as const;
      }),
    );
    return new Map(counts.filter(([, count]) => count > 0));
  });
}

export const photoMetaSchema = z.strictObject({
  id: z.uuid(),
  day: z.iso.date(),
  added: z.int().nonnegative(),
  updated: z.int().nonnegative().optional(),
  title: z.string().max(100),
  description: z.string().max(500),
});

export function validPhotoImage(image: ArrayBuffer) {
  if (image.byteLength < 4 || image.byteLength > maxPhotoBytes) return false;
  const bytes = new Uint8Array(image);
  return (
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9
  );
}

export async function editPhoto(
  id: string,
  title: string,
  description: string,
) {
  await db.transaction("rw", db.photos, async () => {
    const current = await db.photos.get(id);
    if (!current) throw Error("Photo missing");
    if (current.title === title && current.description === description) return;
    await db.photos.update(id, {
      title,
      description,
      updated: Math.max(Date.now(), (current.updated ?? current.added) + 1),
    });
  });
}

export function deletePhoto(id: string) {
  return db.transaction("rw", db.photos, db.photoDeletions, async () => {
    const current = await db.photos.get(id);
    if (!current) return;
    await db.photoDeletions.put({
      id,
      updated: Math.max(Date.now(), (current.updated ?? current.added) + 1),
    });
    await db.photos.delete(id);
  });
}
