import { range } from "../domain/dates";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../infra/db/local";
export function dateName(day: string) {
  return Number(day.slice(5, 7)) + "月" + Number(day.slice(-2)) + "日";
}
export function weekday(day: string) {
  return "星期" + "日一二三四五六"[new Date(day).getUTCDay()];
}
function shift(day: string, delta: number) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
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
  const { from: start, to } = range(day, "week");
  const recorded = useLiveQuery(
    async () =>
      new Set(
        (await db.pages.where("day").between(start, to, true, true).toArray())
          .filter((p) => p.entries.length)
          .map((p) => p.day),
      ),
    [start, to],
  );
  return (
    <>
      <div className="dateHeader">
        <div>
          <label className="picker">
            {dateName(day)}
            <span className="desktop"> {weekday(day)}</span>
            <input
              aria-label="日记日期"
              type="date"
              value={day}
              onChange={(e) => {
                if (/^\d{4}-\d\d-\d\d$/.test(e.target.value))
                  set(e.target.value);
              }}
            />
          </label>
          <p>
            {day.slice(0, 4)}年<span className="mobile"> · {weekday(day)}</span>
          </p>
        </div>
        <button
          className={day === today ? "mobile" : ""}
          onClick={() => set(today)}
        >
          回到今天
        </button>
      </div>
      <section className="week">
        <div className="weekTop">
          <h3>本周</h3>
          <button aria-label="上一周" onClick={() => set(shift(day, -7))}>
            ‹
          </button>
          <button aria-label="下一周" onClick={() => set(shift(day, 7))}>
            ›
          </button>
        </div>
        <div className="seven">
          {[..."一二三四五六日"].map((w, i) => {
            const d = shift(start, i);
            return (
              <button
                aria-label={d}
                aria-pressed={day === d}
                className={
                  (recorded?.has(d) ? "has " : "") + (d > today ? "future" : "")
                }
                key={w}
                onClick={() => set(d)}
              >
                <span>{w}</span>
                {Number(d.slice(-2))}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
