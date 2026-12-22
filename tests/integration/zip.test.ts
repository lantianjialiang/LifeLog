import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import {
  ZipReader,
  BlobReader,
  ZipWriter,
  BlobWriter,
  TextReader,
  TextWriter,
} from "@zip.js/zip.js";
import { pack, unpack } from "../../src/infra/export/archive";
import { inspectImport } from "../../src/infra/db/restore";
import { db } from "../../src/infra/db/local";
const at = "2024-02-29T15:59:59Z";
const p = {
  day: "2024-02-29",
  entries: [
    { text: "\ufeff原文🌈\r\n\n---\n\n", at },
    { text: "同日第二条", at: "2024-02-29T16:13:25Z" },
  ],
  summary: "总结\n",
  stale: true,
};
it("exports readable UTF8 and restores precise boundaries and stale flag", async () => {
  const pages = [p, { ...p, day: "2024-03-01", summary: "", stale: false }];
  const file = await pack(pages);
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const all = await zip.getEntries();
  expect(all.map((e) => e.filename)).toEqual([
    "2024-02/2024-02-29-原始日记.md",
    "2024-02/2024-02-29-AI总结.md",
    "2024-03/2024-03-01-原始日记.md",
    "index.json",
  ]);
  const raw = all[0]!;
  if (raw.directory) throw Error();
  const body = await raw.getData(new TextWriter());
  expect(body.match(/^## .* UTC[+-]\d\d:\d\d/gm)).toHaveLength(2);
  expect(body).toContain(":25 UTC");
  const summary = all[1]!;
  if (summary.directory) throw Error();
  expect(await summary.getData(new TextWriter())).toBe("总结\n");
  await zip.close();
  expect(await unpack(file)).toEqual(pages);
  expect((await inspectImport(pages)).fresh.length).toBe(2);
  expect(await db.pages.count()).toBe(0);
  await inspectImport(pages, true);
  expect((await inspectImport(pages, true)).identical).toBe(2);
  expect(
    (await inspectImport([{ ...p, summary: "冲突" }], true)).conflicts,
  ).toEqual([p.day]);
  expect((await db.pages.get(p.day))?.summary).toBe(p.summary);
});
it("rejects broken archives and unsafe paths", async () => {
  await expect(unpack(new Blob(["bad"]))).rejects.toThrow();
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await writer.add("../bad", new TextReader("x"));
  await expect(unpack(await writer.close())).rejects.toThrow();
});
it("imports the previous daily layout", async () => {
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await zip.add(p.day + "/原始日记.md", new TextReader("旧文"));
  await zip.add(
    "index.json",
    new TextReader(
      JSON.stringify({
        format: "LifeLog-local-1",
        days: [
          {
            day: p.day,
            entries: [{ at, length: 2 }],
            summary: false,
            stale: false,
          },
        ],
      }),
    ),
  );
  expect((await unpack(await zip.close()))[0]?.entries).toEqual([
    { at, text: "旧文" },
  ]);
});
