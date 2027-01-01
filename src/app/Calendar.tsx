import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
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
import { photoCounts } from "../infra/db/photos";
import { dateName, weekday } from "./DayHeader";
import { AICard } from "./Summary";
import { linesOf, sections } from "./Reading";
import { z } from "zod";

function summaryPreview(text: string) {
  return sections(text)
    .filter(({ title }) => !title.startsWith("标签"))
    .flatMap(({ title, body }, index) => [
      index === 0 && /^(?:\d{8}|\d{4}[-/.]|\d{1,2}月|日期)/.test(title)
        ? ""
        : title,
      ...linesOf(body),
    ])
    .filter(Boolean)
    .join(" ");
}

function MonthPicker({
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
  const location = useLocation();
  const navigate = useNavigate();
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
  const photos = useLiveQuery(() => {
    const first = month + "-01";
    return photoCounts(first, Number(range(first, "month").to.slice(-2)));
  }, [month]);
  const records = new Map(
    (pages ?? [])
      .filter((p) => p.entries.length || p.summary)
      .map((p) => [p.day, p]),
  );
  const selected = records.get(day);
  const raw = selected ? bodyOf(selected) : "";
  const photoCount = photos?.get(day) ?? 0;
  const link = "/today?day=" + day + (!raw && photoCount ? "&memory=1" : "");
  return (
    <>
      <div className="calendarSearch">
        <ActionIcon kind="search" />
        <input
          className="search"
          type="search"
          aria-label={t(
            "搜索日记、草稿和每日整理稿",
            "Search entries, drafts and daily summaries",
          )}
          placeholder={t("搜索日记、关键词…", "Search diary entries…")}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {query ? (
        <SearchResults key={query} query={query} />
      ) : (
        <div className="calendarGrid">
          <CalendarPanel
            today={today}
            day={day}
            records={records}
            photoDays={photos && new Set(photos.keys())}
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
                  <p className="excerptTools">
                    {Array.from(raw).length}
                    {t(" 字", " characters")}
                  </p>
                </>
              ) : (
                !photoCount && (
                  <p>
                    {t(" 这一天还没有记录。 ", " No entry for this date. ")}
                  </p>
                )
              )}
              {!!photoCount && (
                <p>{t(`照片 · ${photoCount} 张`, `Photos · ${photoCount}`)}</p>
              )}
              {day <= today && (
                <div className="actions">
                  <Link className="btn primary actionFill" to={link}>
                    <ActionIcon kind="edit" />
                    {raw
                      ? t("继续编辑", "Continue editing")
                      : photoCount
                        ? t("查看照片", "View photos")
                        : t("写日记", "Write entry")}
                  </Link>
                  {raw ? (
                    <Link
                      className="mobile summaryEntry"
                      to={link + "&summary=1"}
                    >
                      <ActionIcon kind="ai" />
                      {t(" AI 总结 ", " AI summary ")}
                    </Link>
                  ) : (
                    <button className="mobile summaryEntry" disabled>
                      <ActionIcon kind="ai" />
                      {t(" AI 总结 ", " AI summary ")}
                    </button>
                  )}
                </div>
              )}
            </section>
            {day <= today && (
              <div className="desktop">
                <AICard
                  to={link + "&summary=1"}
                  description={
                    selected?.summary && summaryPreview(selected.summary)
                  }
                  disabled={!raw}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
function CalendarPanel({
  today,
  day,
  records,
  photoDays,
  set,
  changeMonth,
  label = t("月份", "Month"),
  busy = false,
}: {
  today: string;
  day: string;
  records: Map<string, Page>;
  photoDays?: Set<string>;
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
                className={
                  (p || photoDays?.has(d) ? "has " : "") +
                  (d > today ? "future" : "")
                }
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
