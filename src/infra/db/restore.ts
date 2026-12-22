import { db, snapshot, type Content } from "./local";
export function inspectImport(records: Content[], write = false) {
  return db.transaction(write ? "rw" : "r", db.pages, db.drafts, async () => {
    const incoming = records.map((p) => p.day);
    const existing = await db.pages.bulkGet(incoming);
    const drafts = await db.drafts.bulkGet(incoming);
    const conflicts: string[] = [];
    let identical = 0;
    const fresh = records.filter((p, i) => {
      const old = existing[i];
      if (!old && !drafts[i]) return true;
      if (old && JSON.stringify(snapshot(old)) === JSON.stringify(p))
        identical++;
      else conflicts.push(p.day);
      return false;
    });
    if (write)
      await db.pages.bulkAdd(
        fresh.map((p) => ({
          ...p,
          version: 1,
          updated: new Date().toISOString(),
        })),
      );
    return { fresh, conflicts, identical };
  });
}
