import { expect, it } from "vitest";
import { writingStats } from "../../src/app/medalStats";
import { shiftDay } from "../../src/domain/dates";
function entry(i: number, hour = 12) {
  const day = shiftDay("2024-02-21", i);
  const at = new Date(2024, 1, 21 + i, hour).toISOString();
  return {
    day,
    entries: [{ at, text: "一篇日记" }],
    summary: "## 标签\n标签" + i,
    stale: false,
    updated: at,
    version: 1,
  };
}
it("tracks the first twelve milestones across leap day, using local creation hours", () => {
  const pages = Array.from({ length: 30 }, (_, i) =>
    entry(i, i === 0 ? 6 : i === 1 ? 23 : 12),
  );
  pages[2]!.entries[0]!.text = "🌱".repeat(500);
  const result = writingStats(pages.reverse(), [
    { start: "2024-02-19", updated: pages[0]!.updated, text: "周记" },
  ]);
  expect(result.medals).toHaveLength(24);
  expect(result.medals.slice(0, 12).every((m) => m.day)).toBe(true);
  expect(result.medals.find((m) => m.id === "three")?.day).toBe("2024-02-23");
  expect(result.medals.find((m) => m.id === "thirty")?.day).toBe("2024-03-21");
  expect(result.characters).toBe(500 + 29 * 4);
});
it("excludes stale drafts and duplicate tags, and separates streaks from totals", () => {
  const pages = [entry(0, 7), entry(1, 22), entry(3), entry(4), entry(5)];
  pages[0]!.stale = true;
  for (const p of pages) p.summary = "## 标签\n#Walk #walk #散步";
  const { medals } = writingStats(pages, []);
  const get = (id: string) => medals.find((m) => m.id === id)!;
  expect(get("seven").progress).toBe(3);
  expect(get("three").day).toBe(pages[2]!.day);
  expect(get("tags").progress).toBe(2);
  expect(get("five").progress).toBe(4);
  expect(get("early").day).toBeUndefined();
  expect(get("night").day).toBeUndefined();
  expect(writingStats([], []).medals.every((m) => !m.day)).toBe(true);
});

it("earns long-term milestones only at their thresholds", () => {
  const pages = Array.from({ length: 1000 }, (_, i) => ({
    ...entry(i),
    entries: [{ text: "字".repeat(1000), at: entry(i).updated }],
  }));
  const weeks = Array.from({ length: 100 }, (_, i) => ({
    start: shiftDay("2024-02-19", 7 * i),
    text: "周记",
    updated: pages[i]!.updated,
  }));
  const { medals } = writingStats(pages.slice(0, 999), weeks.slice(0, 99));
  expect(medals.find((m) => m.id === "days1000")).toMatchObject({
    progress: 999,
  });
  expect(medals.find((m) => m.id === "chars1m")?.day).toBeUndefined();
  expect(medals.find((m) => m.id === "weeks100")?.day).toBeUndefined();
  const all = writingStats(pages.reverse(), weeks.reverse()).medals;
  expect(all.slice(12).every((m) => m.day)).toBe(true);
  expect(all.find((m) => m.id === "chars1m")?.day).toBe(
    shiftDay("2024-02-21", 999),
  );
  expect(all.find((m) => m.id === "weeks52")?.day).toBe(
    shiftDay("2024-02-19", 51 * 7),
  );
});

it("distinguishes 30-, 100-, and 365-day totals from the comparable streaks", () => {
  const pages = Array.from({ length: 365 }, (_, i) => entry(i * 2));
  const { medals } = writingStats(pages, []);
  for (const [total, streak, goal] of [
    ["days30", "thirty", 30],
    ["days100", "run100", 100],
    ["days365", "run365", 365],
  ] as const) {
    expect(medals.find((m) => m.id === total)).toMatchObject({
      progress: goal,
      day: pages[goal - 1]!.day,
    });
    expect(medals.find((m) => m.id === streak)?.day).toBeUndefined();
    expect(medals.find((m) => m.id === streak)?.progress).toBe(1);
  }
});
