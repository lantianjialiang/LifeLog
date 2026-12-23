export function parseDay(day: string) {
  const d = new Date(day + "T00:00:00Z");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(d.valueOf()) ||
    isoDay(d) !== day
  )
    throw new RangeError("日期无效");
  return d;
}
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export function stamp(
  now: Date,
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  chosen?: string,
) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const day =
    chosen ??
    ["year", "month", "day"]
      .map((k) => parts.find((p) => p.type === k)?.value)
      .join("-");
  parseDay(day);
  return { day, recordedAt: now.toISOString(), zone };
}
export function range(day: string, unit: "week" | "month" | "year") {
  const d = parseDay(day);
  if (unit === "week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  else if (unit === "month") d.setUTCDate(1);
  else d.setUTCMonth(0, 1);
  const from = isoDay(d);
  if (unit === "week") d.setUTCDate(d.getUTCDate() + 6);
  else if (unit === "month") d.setUTCMonth(d.getUTCMonth() + 1, 0);
  else d.setUTCMonth(11, 31);
  return { from, to: isoDay(d) };
}

export function shiftDay(day: string, delta: number) {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return isoDay(d);
}
export function weekNumber(start: string) {
  const thursday = parseDay(shiftDay(start, 3));
  return Math.ceil(
    (thursday.getTime() -
      parseDay(thursday.toISOString().slice(0, 4) + "-01-01").getTime() +
      86400000) /
      (7 * 86400000),
  );
}
