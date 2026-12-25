import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import {
  blank,
  db,
  save,
  withBody,
  discard,
  recover,
  purge,
  nextPage,
} from "../../src/infra/db/local";
import { tagDays } from "../../src/app/Reading";
import { build, plan } from "../../src/features/review/reviews";
it("restores deleted pages without overwriting a replacement and expires trash after 30 days", async () => {
  const day = "2025-01-01";
  const page = await save(withBody(blank(day), "初稿"), 0);
  const second = await save(
    { ...withBody(page, "新稿"), summary: "整理稿" },
    1,
  );
  const before = Date.now();
  await discard(second);
  const item = (await db.trash.toArray())[0]!;
  expect(item.expires - before).toBeGreaterThanOrEqual(30 * 86400000);
  await recover(item.id);
  expect((await db.pages.get(day))?.summary).toBe("整理稿");
  await discard((await db.pages.get(day))!);
  const last = (await db.trash.toArray())[0]!;
  await save(withBody(blank(day), "替代"), 0);
  await expect(recover(last.id)).rejects.toThrow("当天已有");
  await db.trash.update(last.id, { expires: Date.now() });
  await expect(recover(last.id)).rejects.toThrow("过期");
  expect(await purge()).toBe(1);
});
it("counts each current tag once per day and skips stale summaries", () => {
  const days = [
    "## 标签\n#家人 #家人 #散步",
    "## 标签（2～5 个）\n- 家人\n- 读书",
    "## 标签\n散步、家人",
  ].map((summary, i) =>
    nextPage({ ...blank("2026-01-0" + (i + 1)), summary, stale: i === 2 }),
  );
  expect(
    tagDays(days)
      .filter(([, list]) => list.length >= 2)
      .map(([tag, list]) => tag + " · " + list.length + " 天"),
  ).toEqual(["家人 · 2 天"]);
});
it("rebuilds only affected branches", () => {
  const days = ["2025-01-01", "2026-02-01", "2026-03-01"].map((day) =>
    nextPage(withBody(blank(day), "原文")),
  );
  const cache = new Map(
    days.map((p) => [
      p.day.slice(0, 7),
      {
        id: p.day.slice(0, 7),
        revision: p.day,
        text: "月",
        source: JSON.stringify(["daily", [p.day, p.version, p.updated]]),
      },
    ]),
  );
  cache.set("2025", {
    id: "2025",
    revision: "1",
    text: "年",
    source: JSON.stringify([["2025-01", "2025-01-01"]]),
  });
  days[2]!.version++;
  expect(plan(build("all", days, cache)).map((t) => t.id)).toEqual([
    "2026-03",
    "2026",
    "all",
  ]);
});
