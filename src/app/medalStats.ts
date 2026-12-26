import { bodyOf, type Page, type Weekly } from "../infra/db/local";
import { tagsOf } from "./Reading";
import { stamp } from "../domain/dates";

export const medalIds = [
  "first",
  "short",
  "three",
  "weekly",
  "seven",
  "thirty",
  "long",
  "early",
  "night",
  "five",
  "ten",
  "tags",
  "days30",
  "days100",
  "days365",
  "days1000",
  "run100",
  "run365",
  "chars10k",
  "chars100k",
  "chars1m",
  "weeks12",
  "weeks52",
  "weeks100",
] as const;
export type MedalId = (typeof medalIds)[number];
export type Milestone = {
  id: MedalId;
  progress: number;
  goal: number;
  day?: string;
};
export function writingStats(records: Page[], notes: Weekly[]) {
  const goals: Record<MedalId, number> = {
    first: 1,
    short: 1,
    three: 3,
    weekly: 1,
    seven: 7,
    thirty: 30,
    long: 500,
    early: 1,
    night: 1,
    five: 5,
    ten: 10,
    tags: 10,
    days30: 30,
    days100: 100,
    days365: 365,
    days1000: 1000,
    run100: 100,
    run365: 365,
    chars10k: 10000,
    chars100k: 100000,
    chars1m: 1000000,
    weeks12: 12,
    weeks52: 52,
    weeks100: 100,
  };
  const medals = medalIds.map((id): Milestone => ({
    id,
    progress: 0,
    goal: goals[id],
  }));
  const byId = new Map(medals.map((m) => [m.id, m]));
  function mark(id: MedalId, n: number, day: string) {
    const m = byId.get(id)!;
    m.progress = Math.max(m.progress, Math.min(m.goal, n));
    if (!m.day && n >= m.goal) m.day = day;
  }
  const tags = new Set<string>();
  let days = 0,
    characters = 0,
    run = 0,
    prev = NaN,
    drafts = 0;
  for (const p of [...records].sort((a, b) => a.day.localeCompare(b.day))) {
    const body = bodyOf(p);
    if (!body.trim()) continue;
    const length = Array.from(body).length;
    days++;
    characters += length;
    mark("first", days, p.day);
    mark("three", days, p.day);
    for (const id of ["days30", "days100", "days365", "days1000"] as const)
      mark(id, days, p.day);
    for (const id of ["chars10k", "chars100k", "chars1m"] as const)
      mark(id, characters, p.day);
    if (body.trim().length <= 60 && Array.from(body.trim()).length <= 30)
      mark("short", 1, p.day);
    const when = Date.parse(p.day);
    run = when - prev === 86400000 ? run + 1 : 1;
    prev = when;
    mark("seven", run, p.day);
    mark("thirty", run, p.day);
    mark("run100", run, p.day);
    mark("run365", run, p.day);
    mark("long", length, p.day);
    const at = new Date(p.entries[0]!.at);
    const hour = at.getHours();
    if (hour < 7 && !byId.get("early")?.day) mark("early", 1, stamp(at).day);
    if (hour >= 23 && !byId.get("night")?.day) mark("night", 1, stamp(at).day);
    if (!p.stale && p.summary.trim()) {
      drafts++;
      mark("five", drafts, p.day);
      mark("ten", drafts, p.day);
      if (tags.size < 10)
        for (const tag of tagsOf(p.summary))
          tags.add(tag.normalize().toLowerCase());
      mark("tags", tags.size, p.day);
    }
  }
  const journals = notes
    .filter((w) => w.text.trim())
    .sort((a, b) => a.start.localeCompare(b.start));
  for (const id of ["weekly", "weeks12", "weeks52", "weeks100"] as const) {
    const week = journals[goals[id] - 1];
    mark(id, journals.length, week?.start ?? "");
  }
  return { days, characters, weeks: journals.length, medals };
}
