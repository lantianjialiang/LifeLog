import type {
  Deleted,
  Draft,
  Page,
  Photo,
  PhotoDeletion,
  Review,
  Weekly,
} from "../infra/db/local";

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Open the existing database without upgrading it or creating an empty copy. */
async function existingDatabase(name: string) {
  const request = indexedDB.open(name);
  let missing = false;
  request.onupgradeneeded = () => {
    missing = true;
    request.transaction?.abort();
  };
  try {
    return await read(request);
  } catch (error) {
    if (missing) return undefined;
    throw error;
  }
}

export async function readDiary(month: string) {
  const db = await existingDatabase("LifeLogLocal");
  if (!db) return undefined;
  try {
    const storeNames = [
      "pages",
      "weeks",
      "reviews",
      "drafts",
      "trash",
      "photos",
      "photoDeletions",
    ].filter((name) => db.objectStoreNames.contains(name));
    if (!storeNames.length) return undefined;
    const tx = db.transaction(storeNames, "readonly");
    const monthRange = month
      ? IDBKeyRange.bound(month + "-01", month + "-31")
      : undefined;
    const readAll = <T>(
      name: string,
      range?: IDBKeyRange,
      indexName?: string,
    ): Promise<T[]> => {
      if (!storeNames.includes(name)) return Promise.resolve([]);
      const store = tx.objectStore(name);
      const source = indexName ? store.index(indexName) : store;
      return read(source.getAll(range));
    };
    const [days, weeks, reviews, drafts, trash, photos, deleted] =
      await Promise.all([
        readAll<Page>("pages"),
        readAll<Weekly>("weeks", monthRange),
        readAll<Review>("reviews", month ? IDBKeyRange.only(month) : undefined),
        readAll<Draft>("drafts", monthRange),
        readAll<Deleted>("trash"),
        readAll<Photo>("photos", monthRange, month ? "day" : undefined),
        month ? Promise.resolve([]) : readAll<PhotoDeletion>("photoDeletions"),
      ]);
    return {
      days,
      weeks,
      reviews,
      drafts,
      trash: trash.filter((item) => item.expires > Date.now()),
      photos,
      deleted,
    };
  } finally {
    db.close();
  }
}

export async function readLastSnapshot() {
  const db = await existingDatabase("lifelog-snapshots");
  if (!db) return undefined;
  try {
    if (!db.objectStoreNames.contains("backups")) return undefined;
    const store = db.transaction("backups", "readonly").objectStore("backups");
    const keys = await read(store.index("at").getAllKeys());
    const last = keys.at(-1);
    if (last === undefined) return undefined;
    const snapshot = db
      .transaction("backups", "readonly")
      .objectStore("backups");
    return (await read(snapshot.get(last))) as
      | { at: number; days: number; data: ArrayBuffer; skippedPhotos?: number }
      | undefined;
  } finally {
    db.close();
  }
}
