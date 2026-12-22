import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db } from "../../src/infra/db/local";
import { searchPages } from "../../src/infra/db/search";

beforeEach(async () => {
  await db.pages.clear();
  await db.history.clear();
  await db.drafts.clear();
});

it("collects all matches over years of entries without duplicates", async () => {
  const pages = Array.from({ length: 2000 }, (_, i) => {
    const updated = new Date(Date.UTC(2010, 0, 1 + i)).toISOString();
    return {
      day: updated.slice(0, 10),
      updated,
      version: 1,
      entries: [{ at: updated, text: i % 50 === 0 ? "月亮🌕" : "其他" }],
      summary: "",
      stale: false,
    };
  });
  await db.pages.bulkPut(pages);
  const controller = new AbortController();
  const result = await searchPages("月亮", controller.signal);
  expect(result.days).toBe(40);
  expect(result.hits.map((hit) => hit.day)).toEqual(
    pages
      .filter((_, i) => i % 50 === 0)
      .reverse()
      .map((p) => p.day),
  );
  controller.abort();
  expect((await searchPages("其他", controller.signal)).hits).toEqual([]);
});

it("returns every matching source for a day including drafts", async () => {
  const at = "2024-05-01T08:00:00Z";
  await db.pages.bulkPut([
    {
      day: "2024-03-01",
      version: 2,
      updated: at,
      entries: [{ at, text: "原文里有琥珀" }],
      summary: "总结里也有琥珀",
      stale: false,
    },
    {
      day: "2024-02-01",
      version: 1,
      updated: at,
      entries: [{ at, text: "其他内容" }],
      summary: "总结里也有琥珀",
      stale: false,
    },
  ]);
  await db.drafts.bulkPut([
    { day: "2024-03-01", base: 2, text: "草稿里的琥珀", token: "a" },
    { day: "2024-04-01", base: 0, text: "独立草稿里的琥珀", token: "b" },
  ]);
  const result = await searchPages("琥珀", new AbortController().signal);
  expect(result.days).toBe(3);
  expect(result.hits.map((hit) => hit.day + "/" + hit.source)).toEqual([
    "2024-04-01/草稿",
    "2024-03-01/原文",
    "2024-03-01/AI 总结",
    "2024-03-01/草稿",
    "2024-02-01/AI 总结",
  ]);
  const byDay = await searchPages("2024-03-01", new AbortController().signal);
  expect(byDay.hits.map((hit) => hit.source)).toEqual(["日期"]);
});
