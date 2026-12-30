import { z } from "zod";
import { db, type Photo, type PhotoDeletion } from "../db/local";
import { maxPhotoBytes, photoMetaSchema, validPhotoImage } from "../db/photos";
import * as gh from "../github/client";
import type { Repo } from "./config";
import { t } from "../../app/language";

export const photoIndexName = "photos.json";
const storedPhoto = photoMetaSchema.extend({
  size: z.int().min(4).max(maxPhotoBytes),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
});
const indexSchema = z.strictObject({
  format: z.literal("lifelog-photos-1"),
  photos: z.array(storedPhoto),
  deleted: z.array(
    z.strictObject({ id: z.uuid(), updated: z.int().nonnegative() }),
  ),
});
type PhotoIndex = z.infer<typeof indexSchema>;
type RemotePhoto = z.infer<typeof storedPhoto>;
type LocalPhoto = z.infer<typeof photoMetaSchema>;
const emptyIndex: PhotoIndex = {
  format: "lifelog-photos-1",
  photos: [],
  deleted: [],
};
const indexPath = gh.folder + "/" + photoIndexName;
const version = (photo: LocalPhoto) => photo.updated ?? photo.added;

export async function readPhotoIndex(repo: Repo, token: string, sha: string) {
  const index = indexSchema.parse(
    JSON.parse(await gh.readBlob(repo, token, sha)),
  );
  const ids = [...index.photos, ...index.deleted].map(({ id }) => id);
  if (new Set(ids).size !== ids.length)
    throw Error(
      t(
        "GitHub 照片索引包含重复项。",
        "The GitHub photo index contains duplicate entries.",
      ),
    );
  return index;
}

async function download(repo: Repo, token: string, sha: string, size: number) {
  const image = await gh.readBinaryBlob(repo, token, sha, size);
  if (!validPhotoImage(image))
    throw Error(
      t(
        "GitHub 照片不是有效的 JPEG。",
        "The GitHub photo is not a valid JPEG.",
      ),
    );
  return image;
}

export async function restorePhotos(
  repo: Repo,
  token: string,
  index: PhotoIndex,
) {
  if (index.deleted.length) {
    await db.transaction("rw", db.photos, db.photoDeletions, async () => {
      for (const item of index.deleted) {
        const old = await db.photoDeletions.get(item.id);
        if (!old || old.updated < item.updated) {
          await db.photos.delete(item.id);
          await db.photoDeletions.put(item);
        }
      }
    });
  }
  for (const { sha, size, ...meta } of index.photos) {
    const local = await db.photos.get(meta.id);
    if (
      (local && version(local) >= version(meta)) ||
      (await db.photoDeletions.get(meta.id))
    )
      continue;
    // 图片字节与照片 ID 绑定。已有同一张照片时，仅同步可编辑字段。
    const image = local?.image ?? (await download(repo, token, sha, size));
    await db.transaction("rw", db.photos, db.photoDeletions, async () => {
      if (await db.photoDeletions.get(meta.id)) return;
      const latest = await db.photos.get(meta.id);
      if (!latest) await db.photos.add({ ...meta, image });
      else if (version(latest) < version(meta))
        await db.photos.update(meta.id, {
          title: meta.title,
          description: meta.description,
          updated: version(meta),
        });
    });
  }
}

async function upload(repo: Repo, token: string, photo: Photo) {
  const { id, day, image } = photo;
  if (!validPhotoImage(image))
    throw Error(
      t("本机有无效的 JPEG 照片。", "A local photo is not a valid JPEG."),
    );
  const path = `${gh.folder}/photos/${day.slice(0, 7)}/${id}.jpg`;
  try {
    return await gh.writeBinaryFile(repo, token, path, image);
  } catch (error) {
    // 上一次可能已经上传了 JPEG，之后才在保存索引时失败。
    if (
      !(error instanceof gh.GitHubError) ||
      ![409, 422].includes(error.status)
    )
      throw error;
    const existing = await gh.fileInfo(repo, token, path);
    if (!existing || existing.size !== image.byteLength) throw error;
    const bytes = await download(repo, token, existing.sha, existing.size);
    const local = new Uint8Array(image);
    if (!new Uint8Array(bytes).every((byte, i) => byte === local[i]))
      throw error;
    return existing;
  }
}

export async function pushPhotos(repo: Repo, token: string, indexSha?: string) {
  const [local, deletions] = await db.transaction(
    "r",
    db.photos,
    db.photoDeletions,
    async () => {
      const photos: LocalPhoto[] = [];
      await db.photos.each(
        ({ id, day, added, updated, title, description }) => {
          photos.push(
            photoMetaSchema.parse({
              id,
              day,
              added,
              updated,
              title,
              description,
            }),
          );
        },
      );
      return [photos, await db.photoDeletions.toArray()] as const;
    },
  );
  if (!local.length && !deletions.length) return 0;
  const index = indexSha
    ? await readPhotoIndex(repo, token, indexSha)
    : emptyIndex;
  const stored = new Map<string, RemotePhoto>(
    index.photos.map((photo) => [photo.id, photo]),
  );
  const deleted = new Map<string, PhotoDeletion>(
    index.deleted.map((item) => [item.id, item]),
  );
  const newDeletions = deletions.filter(
    (item) => item.updated > (deleted.get(item.id)?.updated ?? -1),
  );
  for (const item of newDeletions) {
    stored.delete(item.id);
    deleted.set(item.id, item);
  }
  const changed = local.filter(
    (photo) =>
      !deleted.has(photo.id) &&
      (!stored.has(photo.id) ||
        version(photo) > version(stored.get(photo.id)!)),
  );
  if (!changed.length && !newDeletions.length) return 0;
  const info = await gh.info(repo, token);
  if (!info.private)
    throw Error(
      t(
        "目标仓库不是私有仓库，已停止同步。",
        "Photo sync requires a private repository.",
      ),
    );
  for (const meta of changed) {
    const current = stored.get(meta.id);
    if (current) {
      stored.set(meta.id, {
        ...current,
        title: meta.title,
        description: meta.description,
        updated: version(meta),
      });
    } else {
      const photo = await db.photos.get(meta.id);
      if (!photo) continue;
      const { image, ...latest } = photo;
      const { sha } = await upload(repo, token, photo);
      stored.set(meta.id, { ...latest, sha, size: image.byteLength });
    }
  }
  const next = indexSchema.parse({
    format: emptyIndex.format,
    photos: [...stored.values()],
    deleted: [...deleted.values()],
  });
  await gh.writeFile(repo, token, indexPath, JSON.stringify(next), indexSha);
  return 1;
}
