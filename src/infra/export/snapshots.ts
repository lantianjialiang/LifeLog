import Dexie, { type Table } from "dexie";

type Snapshot = {
  id: string;
  at: number;
  days: number;
  /** 存字节而不是 Blob：部分浏览器（Safari/WebKit）不允许把 Blob 写进 IndexedDB。 */
  data: ArrayBuffer;
};

const db = new Dexie("lifelog-snapshots") as Dexie & {
  backups: Table<Snapshot, string>;
};
db.version(1).stores({ backups: "id,at" });

/** 只留最近几份，避免自动备份把空间占满。 */
const keep = 3;

/** 存一份自动备份。只覆盖 Cache Storage 之外的独立数据库，不动日记库。 */
export async function saveSnapshot(blob: Blob, days: number) {
  const item: Snapshot = {
    id: crypto.randomUUID(),
    at: Date.now(),
    days,
    data: await blob.arrayBuffer(),
  };
  await db.backups.put(item);
  const all = await db.backups.orderBy("at").reverse().toArray();
  for (const old of all.slice(keep)) await db.backups.delete(old.id);
  return item;
}

/** 最近一次自动备份；读出来时把字节还原成 ZIP。 */
export async function latestSnapshot() {
  const item = await db.backups.orderBy("at").reverse().first();
  if (!item) return undefined;
  return {
    id: item.id,
    at: item.at,
    days: item.days,
    blob: new Blob([item.data], { type: "application/zip" }),
  };
}

export async function clearSnapshots() {
  await db.backups.clear();
}

export async function countSnapshots() {
  return db.backups.count();
}
