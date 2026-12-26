import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { useEffect, useRef } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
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
      <button
        aria-label={t("上个月", "Previous month")}
        onClick={() => step(-1)}
      >
        ‹
      </button>
      <label className="picker">
        {t(
          month.slice(0, 4) + "年" + Number(month.slice(-2)) + "月",
          new Date(month + "-01").toLocaleDateString("en", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }),
        )}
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
      <button aria-label={t("下个月", "Next month")} onClick={() => step(1)}>
        ›
      </button>
    </div>
  );
}
export function Calendar({ today }: { today: string }) {
  const [params] = useSearchParams();
  const day = z.iso.date().safeParse(params.get("day")).data ?? today;
  const reading = params.get("entry") === "full";
  const location = useLocation();
  const navigate = useNavigate();
  const entryHeading = useRef<HTMLHeadingElement>(null);
  const readLink = useRef<HTMLAnchorElement>(null);
  const wasReading = useRef(false);
  const q: string = location.state?.calendarQuery ?? "";
  function search(calendarQuery: string) {
    void navigate(
      { search: location.search },
      { replace: true, state: { calendarQuery } },
    );
  }
  function selectDay(next: string) {
    void navigate("/calendar?day=" + next, {
      replace: true,
      state: location.state,
    });
  }
  const query = q.trim();
  const month = day.slice(0, 7);
  const pages = useLiveQuery(() => monthPages(month), [month]);
  const records = new Map(
    (pages ?? [])
      .filter((p) => p.entries.length || p.summary)
      .map((p) => [p.day, p]),
  );
  const selected = records.get(day);
  const raw = selected ? bodyOf(selected) : "";
  const link = "/today?day=" + day;
  const calendarLink = "/calendar?day=" + day;
  useEffect(() => {
    if (reading) {
      entryHeading.current?.closest("main")?.scrollTo(0, 0);
      window.scrollTo(0, 0);
      entryHeading.current?.focus({ preventScroll: true });
    } else if (wasReading.current) {
      readLink.current?.focus();
    }
    wasReading.current = reading;
  }, [reading, day]);

  if (reading)
    return (
      <div className="calendarReading">
        <Link className="btn soft" to={calendarLink} replace>
          <ActionIcon kind="back" />
          {t("返回日历", "Back to calendar")}
        </Link>
        <article>
          <h2 ref={entryHeading} tabIndex={-1}>
            {t(
              day.slice(0, 4) + "年" + dateName(day),
              dateName(day) + ", " + day.slice(0, 4),
            )}{" "}
            {weekday(day)}
          </h2>
          {raw ? (
            <Link className="prose originalEdit" to={"/today?day=" + day}>
              {raw}
            </Link>
          ) : (
            <p className="prose">
              {pages
                ? t("这一天还没有记录。", "No entry for this date.")
                : t("正在读取日记…", "Loading entry…")}
            </p>
          )}
        </article>
      </div>
    );
  return (
    <>
      <input
        className="search"
        type="search"
        aria-label={t(
          "搜索日记、草稿和每日整理稿",
          "Search entries, drafts and daily summaries",
        )}
        placeholder={t(
          "搜索日记、草稿和每日整理稿",
          "Search entries, drafts and daily summaries",
        )}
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
            set={selectDay}
            changeMonth={(m) =>
              selectDay(m === today.slice(0, 7) ? today : m + "-01")
            }
          />
          <div className="calDetail">
            <section>
              <h2>
                {dateName(day)} {weekday(day)}
              </h2>
              {raw ? (
                <>
                  <p className="calExcerpt">{raw}</p>
                  <div className="excerptTools">
                    <span>
                      {Array.from(raw).length}
                      {t(" 字", " characters")}
                    </span>
                    <Link
                      className="plain"
                      ref={readLink}
                      to={calendarLink + "&entry=full"}
                    >
                      {t("读全文", "Read full entry")}
                    </Link>
                  </div>
                </>
              ) : (
                <p>{t(" 这一天还没有记录。 ", " No entry for this date. ")}</p>
              )}
              {day <= today && (
                <div className="actions">
                  <Link className="btn primary actionFill" to={link}>
                    <ActionIcon kind="edit" />
                    {raw
                      ? t("继续编辑", "Continue editing")
                      : t("写日记", "Write entry")}
                  </Link>
                  <Link className="btn soft mobile" to={link + "&summary=1"}>
                    <ActionIcon kind="ai" />
                    {t(" AI 总结 ", " AI summary ")}
                  </Link>
                </div>
              )}
            </section>
            {day <= today && (
              <div className="desktop">
                <AICard
                  to={link + "&summary=1"}
                  description={selected?.summary}
                />
              </div>
            )}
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
  label = t("月份", "Month"),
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
          {t(" 回到今天 ", " Back to today ")}
        </button>
      </div>
      <div className="dates">
        {[..."一二三四五六日"].map((w, i) => (
          <span key={w}>{t(w, ["M", "T", "W", "T", "F", "S", "S"][i]!)}</span>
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
                disabled={d > today && !p}
                className={(p ? "has " : "") + (d > today ? "future" : "")}
                onClick={() => set(d)}
              >
                {i + 1}
                {p && (
                  <small>
                    {d === today ? t("今天 · ", "Today · ") : ""}
                    {p.entries[0]?.text || p.summary}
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
