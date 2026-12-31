import { t } from "./language";
import { range, shiftDay } from "../domain/dates";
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
export function nextWeek(day: string, today: string) {
  return range(day, "week").to >= today
    ? null
    : shiftDay(day, 7) > today
      ? today
      : shiftDay(day, 7);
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
            onClick={() => set(shiftDay(day, -7))}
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
    const dates = Array.from({ length: 7 }, (_, i) => shiftDay(start, i));
    const [pages, photoCounts] = await Promise.all([
      db.pages.where("day").between(start, to, true, true).toArray(),
      // Count only the visible days without opening a photo index cursor.
      db.transaction("r", db.photos, () =>
        Promise.all(
          dates.map((date) => db.photos.where("day").equals(date).count()),
        ),
      ),
    ]);
    return new Set([
      ...pages.filter((p) => p.entries.length).map((p) => p.day),
      ...dates.filter((_, i) => photoCounts[i]),
    ]);
  }, [start, to]);
  return (
    <div className="seven">
      {[..."一二三四五六日"].map((w, i) => {
        const d = shiftDay(start, i);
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
