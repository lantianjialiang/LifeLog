import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { range } from "../domain/dates";
import { SearchResults } from "./SearchResults";
import { useLiveQuery } from "dexie-react-hooks";
import { bodyOf, monthPages, type Page } from "../infra/db/local";
import { dateName, weekday } from "./DayHeader";
import { AICard } from "./Summary";
import { z } from "zod";
export function MonthPicker({
  month,
  set,
  label,
}: {
  month: string;
  set: (m: string) => void;
  label: string;
}) {
  function step(n: number) {
    const d = new Date(month + "-01");
    d.setUTCMonth(d.getUTCMonth() + n);
    if (d.getUTCFullYear() > 0 && d.getUTCFullYear() <= 9999)
      set(d.toISOString().slice(0, 7));
  }
  return (
    <div className="monthPick">
      <button aria-label="上个月" onClick={() => step(-1)}>
        ‹
      </button>
      <label className="picker">
        {month.slice(0, 4)}年{Number(month.slice(-2))}月
        <input
          aria-label={label}
          type="month"
          value={month}
          onChange={(e) => {
            if (/^\d{4}-(0[1-9]|1[012])$/.test(e.target.value))
              set(e.target.value);
          }}
        />
      </label>
      <button aria-label="下个月" onClick={() => step(1)}>
        ›
      </button>
    </div>
  );
}
export function Calendar({ today }: { today: string }) {
  const [params] = useSearchParams();
  const initial = z.iso.date().safeParse(params.get("day")).data ?? today;
  const [q, search] = useState(""),
    [day, set] = useState(initial);
  const query = q.trim();
  const month = day.slice(0, 7);
  const pages = useLiveQuery(() => monthPages(month), [month]) ?? [];
  const records = new Map(
    pages.filter((p) => p.entries.length || p.summary).map((p) => [p.day, p]),
  );
  const selected = records.get(day);
  const raw = selected ? bodyOf(selected) : "";
  const link = "/today?day=" + day;
  return (
    <>
      <input
        className="search"
        type="search"
        aria-label="搜索全部日记和总结"
        placeholder="搜索全部日记和总结"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {query ? (
        <SearchResults key={query} query={query} />
      ) : (
        <div className="calendarGrid">
          <CalendarPanel
            today={today}
            day={day}
            records={records}
            set={set}
            changeMonth={(m) =>
              set(m === today.slice(0, 7) ? today : m + "-01")
            }
          />
          <div className="calDetail">
            <section>
              <h2>
                {dateName(day)} {weekday(day)}
              </h2>
              {raw ? (
                <>
                  <div className="prose desktop">{raw}</div>
                  <p>
                    <span className="mobile">{raw.slice(0, 50)} · </span>
                    {Array.from(raw).length} 字
                  </p>
                </>
              ) : (
                <p>这一天还没有记录。</p>
              )}
              <div className="actions">
                <Link className="btn primary" to={link}>
                  {raw ? "继续编辑" : "写日记"}
                </Link>
                <Link className="btn soft mobile" to={link + "&summary=1"}>
                  AI 总结
                </Link>
              </div>
            </section>
            <div className="desktop">
              <AICard
                to={link + "&summary=1"}
                description={selected?.summary}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
export function CalendarPanel({
  today,
  day,
  records,
  set,
  changeMonth,
  label = "月份",
  busy = false,
}: {
  today: string;
  day: string;
  records: Map<string, Page>;
  set: (day: string) => void;
  changeMonth: (month: string) => void;
  label?: string;
  busy?: boolean;
}) {
  const month = day.slice(0, 7),
    first = month + "-01";
  return (
    <section className="calendarPanel" inert={busy}>
      <div className="tools">
        <MonthPicker label={label} month={month} set={changeMonth} />
        <button
          className="desktop"
          onClick={() => changeMonth(today.slice(0, 7))}
        >
          回到今天
        </button>
      </div>
      <div className="dates">
        {[..."一二三四五六日"].map((w) => (
          <span key={w}>{w}</span>
        ))}
        {Array.from(
          { length: Number(range(first, "month").to.slice(-2)) },
          (_, i) => {
            const d = month + "-" + String(i + 1).padStart(2, "0"),
              p = records.get(d);
            return (
              <button
                key={d}
                aria-label={d}
                aria-pressed={d === day}
                style={
                  i
                    ? {}
                    : {
                        gridColumnStart: new Date(first).getUTCDay() || 7,
                      }
                }
                className={(p ? "has " : "") + (d > today ? "future" : "")}
                onClick={() => set(d)}
              >
                {i + 1}
                {p && (
                  <small>
                    {d === today ? "今天 · " : ""}
                    {(p.entries[0]?.text || p.summary).slice(0, 12)}
                  </small>
                )}
              </button>
            );
          },
        )}
      </div>
    </section>
  );
}
