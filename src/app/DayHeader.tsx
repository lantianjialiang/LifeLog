import { t } from "./language";
import { range } from "../domain/dates";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../infra/db/local";
export function dateName(day: string) {
  return t(
    Number(day.slice(5, 7)) + "月" + Number(day.slice(-2)) + "日",
    new Date(day).toLocaleDateString("en", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
  );
}
export function weekday(day: string) {
  return t(
    "星期" + "日一二三四五六"[new Date(day).getUTCDay()],
    new Date(day).toLocaleDateString("en", {
      weekday: "long",
      timeZone: "UTC",
    }),
  );
}
function shift(day: string, delta: number) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
export function nextWeek(day: string, today: string) {
  return range(day, "week").to >= today
    ? null
    : shift(day, 7) > today
      ? today
      : shift(day, 7);
}
export function DayHeader({
  day,
  set,
  today,
}: {
  day: string;
  set: (day: string) => void;
  today: string;
}) {
  return (
    <>
      <div className="dateHeader">
        <div>
          <label className="picker">
            <span className="dateYear">
              {t(day.slice(0, 4) + "年", day.slice(0, 4))}
            </span>
            {dateName(day)} <span className="dateWeekday">{weekday(day)}</span>
            {day === today && (
              <span className="todayFlag">{t("今天", "Today")}</span>
            )}
            <input
              aria-label={t("日记日期", "Diary date")}
              type="date"
              max={today}
              value={day}
              onChange={(e) => {
                if (
                  e.target.value <= today &&
                  /^\d{4}-\d\d-\d\d$/.test(e.target.value)
                )
                  set(e.target.value);
              }}
            />
          </label>
        </div>
        <button
          className={day === today ? "mobile" : ""}
          onClick={() => set(today)}
        >
          {t(" 回到今天 ", " Back to today ")}
        </button>
      </div>
      <section className="week">
        <div className="weekTop">
          <h3>
            {range(day, "week").from === range(today, "week").from
              ? t("本周", "This week")
              : dateName(range(day, "week").from) +
                " – " +
                dateName(range(day, "week").to)}
          </h3>
          <button
            aria-label={t("上一周", "Previous week")}
            onClick={() => set(shift(day, -7))}
          >
            ‹
          </button>
          <button
            aria-label={t("下一周", "Next week")}
            disabled={!nextWeek(day, today)}
            onClick={() => set(nextWeek(day, today) ?? day)}
          >
            ›
          </button>
        </div>
        <WeekDates day={day} today={today} set={set} />
      </section>
    </>
  );
}

export function WeekDates({
  day,
  today,
  set,
}: {
  day: string;
  today: string;
  set: (day: string) => void;
}) {
  const { from: start, to } = range(day, "week");
  const recorded = useLiveQuery(async () => {
    const [pages, dates] = await Promise.all([
      db.pages.where("day").between(start, to, true, true).toArray(),
      db.photos.where("day").between(start, to, true, true).uniqueKeys(),
    ]);
    return new Set([
      ...pages.filter((p) => p.entries.length).map((p) => p.day),
      ...dates,
    ]);
  }, [start, to]);
  return (
    <div className="seven">
      {[..."一二三四五六日"].map((w, i) => {
        const d = shift(start, i);
        return (
          <button
            aria-label={d}
            disabled={d > today}
            aria-pressed={day === d}
            className={
              (recorded?.has(d) ? "has " : "") + (d > today ? "future" : "")
            }
            key={w}
            onClick={() => set(d)}
          >
            <span>{t(w, ["M", "T", "W", "T", "F", "S", "S"][i]!)}</span>
            {Number(d.slice(-2))}
          </button>
        );
      })}
    </div>
  );
}
