import { ActionIcon } from "./ActionIcon";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db, bodyOf } from "../infra/db/local";
import { range, shiftDay, weekNumber } from "../domain/dates";
import { dateName } from "./DayHeader";
import { config } from "./Model";
import { endpoint, failure } from "../infra/ai/local";
import {
  build,
  period,
  plan,
  generate,
  usable,
} from "../features/review/reviews";
import { Reading, Chips, Themes, sections, linesOf } from "./Reading";
import { Rhythm, levelOf, type Cell } from "./Rhythm";
import {
  Figures,
  Next,
  chars,
  measure,
  streakRow,
  wordFigure,
  unrecorded,
  type Figure,
} from "./Figures";
import { Weekly } from "./Weekly";
import { t, locale } from "./language";
function periodText(id: string) {
  if (id === "all") return t("全部", "All-time");
  const year = id.slice(0, 4);
  if (id.length === 4) return t(year + "年", year);
  return t(
    year + "年" + Number(id.slice(5)) + "月",
    new Date(id + "-01").toLocaleDateString("en", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
  );
}
const pad = (n: number) => String(n).padStart(2, "0");
const weekdays = () =>
  [..."一二三四五六日"].map((w, i) =>
    t(w, ["M", "T", "W", "T", "F", "S", "S"][i]!),
  );
export function Month({ today }: { today: string }) {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const weekly = tabParam == null || tabParam === "week";
  const mode = params.get("mode");
  const tab = Math.max(0, ["month", "year", "all"].indexOf(tabParam ?? ""));
  const [busy, lock] = useState(false);
  function switchTab(index: number) {
    setParams({ tab: ["month", "year", "all"][index]! });
  }
  function choose(index: number) {
    if (index === -1) setParams({ tab: "week" });
    else switchTab(index);
  }

  return (
    <div
      className={
        "recap " + (weekly ? "weekRecap" : ["byMonth", "byYear", "byAll"][tab])
      }
    >
      <div className="segments reviewTabs" hidden={weekly && !!mode}>
        {[
          t("周", "Week"),
          t("月", "Month"),
          t("年", "Year"),
          t("全部", "All"),
        ].map((label, i) => (
          <button
            key={i}
            disabled={busy}
            aria-pressed={weekly ? i === 0 : tab === i - 1}
            onClick={() => choose(i - 1)}
          >
            {label}
          </button>
        ))}
      </div>
      {weekly ? (
        <Weekly today={today} />
      ) : (
        <Periods
          today={today}
          tab={tab}
          switchTab={switchTab}
          busy={busy}
          lock={lock}
        />
      )}
    </div>
  );
}
function MonthJournals({ month }: { month: string }) {
  const { from, to } = range(month + "-01", "month");
  const weeks = useLiveQuery(
    () => db.weeks.where("start").between(from, to, true, true).primaryKeys(),
    [from, to],
  );
  const starts: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    if (new Date(day).getUTCDay() === 1) starts.push(day);
    if (day === to) break;
  }
  return (
    <section className="monthJournals">
      <h2>{t("本月周记", "Weekly journals")}</h2>
      {starts.map((start) => (
        <Link
          className="lineRow"
          key={start}
          to={"/review?tab=week&week=" + start}
        >
          <span>
            {t("第" + weekNumber(start) + "周", "Week " + weekNumber(start))}{" "}
            {dateName(start)} – {dateName(shiftDay(start, 6))}
          </span>
          <small>
            {weeks?.includes(start) ? t("已写", "Written") : t("查看", "Open")}{" "}
            ›
          </small>
        </Link>
      ))}
    </section>
  );
}
function Periods({
  today,
  tab,
  switchTab,
  busy,
  lock,
}: {
  today: string;
  tab: number;
  switchTab: (i: number) => void;
  busy: boolean;
  lock: (busy: boolean) => void;
}) {
  const [month, set] = useState(today.slice(0, 7));
  const year = month.slice(0, 4),
    id = [month, year, "all"][tab]!;
  const data = useLiveQuery(async () => ({
    pages: (await db.pages.toArray()).filter((p) => p.entries.length),
    cache: new Map((await db.reviews.toArray()).map((r) => [r.id, r])),
  }));
  const [info, msg] = useState(""),
    [full, expand] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    top.current?.closest("main")?.scrollTo(0, 0);
    expand(false);
    msg("");
  }, [id]);
  if (!data) return <p>{t(" 正在读取回顾… ", " Loading review… ")}</p>;
  const { pages, cache } = data;
  const days = pages.filter((p) => id === "all" || p.day.startsWith(id));
  const node = build(id, days, cache),
    saved = node.saved;
  const past = pages
    .filter((p) => p.day < today && p.day.slice(5) === today.slice(5))
    .reverse();
  const n = days.length;
  function shift(delta: number) {
    const d = new Date(month + "-01");
    d.setUTCMonth(d.getUTCMonth() + delta * (tab ? 12 : 1));
    if (d.getUTCFullYear() > 0 && d.getUTCFullYear() <= 9999)
      set(d.toISOString().slice(0, 7));
  }
  const tasks = plan(node);
  const pendingDays = tasks
    .filter((t) => t.id.length === 7)
    .flatMap((t) => t.days);
  const skipped = pendingDays.filter((p) => !usable(p));
  const blocked = tasks.find((t) => t.id.length === 7 && !t.days.some(usable));
  async function run() {
    if (blocked) {
      msg(
        t(
          periodText(blocked.id) + "没有可用的每日 AI 整理稿，请先生成或更新。",
          "No usable daily AI drafts for " +
            periodText(blocked.id) +
            " yet. Create or update them first.",
        ),
      );
      return;
    }

    const missing = tasks.slice(0, -1).filter((x) => !x.saved);
    const note =
      (missing.length
        ? t(
            "缺少 " +
              missing.map((x) => periodText(x.id)).join("、") +
              " 的总结，需先补生成。\n",
            "Missing summaries for " +
              missing.map((x) => periodText(x.id)).join(", ") +
              ". Generate them first.\n",
          )
        : "") +
      (tasks.length > 1
        ? t(
            "将依次生成或更新 " +
              tasks.map((x) => periodText(x.id)).join("、") +
              "，共 " +
              tasks.length +
              " 次请求。\n",
            "Will generate or update " +
              tasks.map((x) => periodText(x.id)).join(", ") +
              ", " +
              tasks.length +
              " requests in total.\n",
          )
        : "") +
      (pendingDays.length
        ? t(
            "月总结只发送 " +
              (pendingDays.length - skipped.length) +
              " 天的每日 AI 整理稿和日期。",
            "The monthly summary only sends " +
              (pendingDays.length - skipped.length) +
              " days of daily AI drafts and dates. ",
          )
        : "") +
      (skipped.length
        ? t(
            "将跳过 " + skipped.length + " 天缺失或过期的整理稿。",
            "Skipping " +
              skipped.length +
              " days with missing or outdated drafts. ",
          )
        : "") +
      (tab > 0
        ? t(
            "年总结只读取月总结。",
            "The annual summary reads monthly summaries. ",
          )
        : "") +
      (tab === 2
        ? t(
            "全部总结只读取年总结。",
            "The all-time summary reads annual summaries. ",
          )
        : "") +
      t(
        "不会发送日记原文。\n确认使用 " +
          endpoint(config.base) +
          " 生成" +
          periodText(id) +
          "总结？",
        "Diary entries are never sent.\nGenerate the " +
          periodText(id) +
          " summary with " +
          endpoint(config.base) +
          "?",
      );
    if (!confirm(note)) return;
    lock(true);
    const c = new AbortController();
    controller.current = c;
    try {
      for (const [i, task] of tasks.entries()) {
        msg(
          t(
            "正在生成" +
              periodText(task.id) +
              "总结 · " +
              (i + 1) +
              "/" +
              tasks.length,
            "Generating " +
              periodText(task.id) +
              " summary · " +
              (i + 1) +
              "/" +
              tasks.length,
          ),
        );
        const timer = setTimeout(() => c.abort("timeout"), 120000);
        try {
          await generate(task, config, c.signal);
        } finally {
          clearTimeout(timer);
        }
      }
      msg("");
    } catch (e) {
      msg(failure(e, c.signal));
    } finally {
      lock(false);
    }
  }
  const parts = sections(saved?.text ?? "");
  const part = (name: string) =>
    parts.find((p) => p.title.startsWith(name))?.body ?? "";
  const title = [
    t("本月总结", "monthly summary"),
    t("年总结", "annual summary"),
    t("全部总结", "all-time summary"),
  ][tab]!;
  const action = busy ? (
    <button onClick={() => controller.current?.abort()}>
      <ActionIcon kind="cancel" />
      {t(" 取消生成 ", " Cancel generation ")}
    </button>
  ) : !n ? (
    saved ? (
      <button
        className="soft"
        onClick={() => {
          if (
            confirm(
              t(
                "已无日记，清除这份旧总结？",
                "There are no entries left. Remove this old summary?",
              ),
            )
          )
            void db.reviews
              .delete(id)
              .catch(() =>
                msg(t("清除失败，请重试。", "Could not clear it. Try again.")),
              );
        }}
      >
        <ActionIcon kind="trash" />
        {t(" 清除旧总结 ", " Clear old summary ")}
      </button>
    ) : (
      <p>{t(" 暂无记录 ", " No entries ")}</p>
    )
  ) : !config.model ? (
    <Link className="btn soft" to="/settings?panel=model">
      <ActionIcon kind="connect" />
      {t(" 连接 AI 模型 ", " Connect AI model ")}
    </Link>
  ) : (
    <button
      aria-label={
        saved && node.stale ? title + t("可更新", "can be updated") : undefined
      }
      className={tab ? "primary actionFill" : "soft actionFill"}
      onClick={() => void run()}
    >
      <ActionIcon kind="ai" />
      {!saved
        ? t("生成", "Generate ") + title
        : node.stale
          ? t("更新", "Update ") + title
          : t("重新生成", "Regenerate")}
    </button>
  );
  const first = part("本月一句话");
  const timeline = linesOf(part(tab ? "时间线" : "重要的事"));
  const annualPreview = tab === 1 && !!(part("年度关键词") || timeline.length);
  const months = Array.from({ length: 12 }, (_, i) => year + "-" + pad(i + 1));
  const yearSpan = [...new Set(days.map((p) => p.day.slice(0, 4)))];
  const generated = saved?.generatedAt
    ? new Date(saved.generatedAt).toLocaleDateString(locale(), {
        month: "long",
        day: "numeric",
      })
    : "";
  const recorded = new Set(days.map((p) => p.day));
  const byDay = new Map(days.map((p) => [p.day, p]));
  const m = measure(days);
  const children = node.children;
  const readyCount = children.filter((c) => c.saved).length;
  const usableCount = days.filter(usable).length;
  const ready = !tab
    ? t(
        "基于 " + usableCount + "/" + n + " 天的整理稿",
        "Based on " + usableCount + " of " + n + " daily drafts",
      ) +
      (skipped.length
        ? t(
            " · " + skipped.length + " 天待生成或更新",
            " · " + skipped.length + " need creating or updating",
          )
        : "")
    : tab === 1
      ? t(
          "基于 " + readyCount + "/" + children.length + " 个月总结",
          "Based on " +
            readyCount +
            " of " +
            children.length +
            " monthly summaries",
        )
      : t(
          "基于 " + readyCount + "/" + children.length + " 个年总结",
          "Based on " +
            readyCount +
            " of " +
            children.length +
            " annual summaries",
        );
  const sumOf = (prefix: string) =>
    days
      .filter((p) => p.day.startsWith(prefix))
      .reduce((total, p) => total + chars(p), 0);
  let cells: Cell[] = [],
    columns = 7,
    blanks = 0,
    header: string[] | undefined,
    caption = "";
  if (!tab) {
    const firstDay = month + "-01";
    const last = Number(range(firstDay, "month").to.slice(-2));
    blanks = (new Date(firstDay).getUTCDay() + 6) % 7;
    const values = Array.from({ length: last }, (_, i) => {
      const page = byDay.get(month + "-" + pad(i + 1));
      return page ? chars(page) : 0;
    });
    const max = Math.max(0, ...values);
    cells = values.map((value, i) => {
      const day = month + "-" + pad(i + 1);
      return {
        key: day,
        label: String(i + 1),
        title: day,
        name: dateName(day),
        level: levelOf(value, max),
        to: "/today?day=" + day,
      };
    });
    header = weekdays();
    caption = t(
      "节奏 · 深浅 = 当天字数，点格子进入当天",
      "Rhythm · shade shows characters that day; tap a cell to open it",
    );
  } else if (tab === 1) {
    const values = months.map(sumOf);
    const max = Math.max(0, ...values);
    cells = months.map((key, i) => ({
      key,
      label: t(
        i + 1 + "月",
        new Date(key + "-01").toLocaleDateString("en", {
          month: "short",
          timeZone: "UTC",
        }),
      ),
      title: periodText(key),
      level: levelOf(values[i]!, max),
      onClick: () => {
        set(key);
        switchTab(0);
      },
    }));
    columns = 6;
    caption = t(
      "节奏 · 深浅 = 当月字数，点格子进入该月",
      "Rhythm · shade shows characters that month; tap a cell to open it",
    );
  } else {
    const values = yearSpan.map(sumOf);
    const max = Math.max(0, ...values);
    cells = yearSpan.map((key, i) => {
      const lastDay = days.filter((p) => p.day.startsWith(key)).at(-1)!;
      return {
        key,
        label: key,
        title: key,
        name: t(key + "年", key),
        level: levelOf(values[i]!, max),
        onClick: () => {
          set(lastDay.day.slice(0, 7));
          switchTab(1);
        },
      };
    });
    columns = 4;
    caption = t(
      "节奏 · 深浅 = 当年字数，点格子进入该年",
      "Rhythm · shade shows characters that year; tap a cell to open it",
    );
  }
  const figures: Figure[] = !tab
    ? [
        {
          key: "days",
          value: n + t(" 天", " days"),
          label: t("记录", "Recorded"),
          rows: unrecorded(
            month + "-01",
            range(month + "-01", "month").to < today
              ? range(month + "-01", "month").to
              : today,
            recorded,
          ).map((day) => ({
            key: day,
            text: dateName(day),
            hint: t("补写 ›", "Write ›"),
            to: "/today?day=" + day,
          })),
        },
        wordFigure(m, days),
        {
          key: "streak",
          value: m.longest + t(" 天", " days"),
          label: t("连续", "Streak"),
          rows: [streakRow(m)],
        },
      ]
    : tab === 1
      ? [
          {
            key: "days",
            value: n + t(" 天", " days"),
            label: t("记录", "Recorded"),
            rows: [
              {
                key: "coverage",
                text: t("覆盖月份", "Months covered"),
                hint: String(children.length),
              },
              ...months.map((key) => {
                const count =
                  children.find((child) => child.id === key)?.days.length ?? 0;
                return {
                  key,
                  text: periodText(key),
                  hint: count + t(" 天 ›", " days ›"),
                  onClick: () => {
                    set(key);
                    switchTab(0);
                  },
                };
              }),
            ],
          },
          wordFigure(m, days),
          {
            key: "streak",
            value: m.longest + t(" 天", " days"),
            label: t("最长连续", "Longest run"),
            rows: [streakRow(m)],
          },
        ]
      : [
          {
            key: "days",
            value: n + t(" 天", " days"),
            label: t("记录", "Recorded"),
            rows: children.map((c) => ({
              key: c.id,
              text:
                t(c.id + "年", c.id) +
                " · " +
                c.days.length +
                t(" 天", " days"),
              hint: "›",
              onClick: () => {
                set(c.days.at(-1)!.day.slice(0, 7));
                switchTab(1);
              },
            })),
          },
          wordFigure(m, days),
          {
            key: "streak",
            value: m.longest + t(" 天", " days"),
            label: t("最长连续", "Longest run"),
            rows: [streakRow(m)],
          },
        ];
  const summary = !tab ? (
    <section className="summaryBlock">
      <h2>{t(" 本月 AI 总结 ", " Monthly AI summary ")}</h2>
      {n > 0 && <p className="ready">{ready}</p>}
      {!saved && n > 0 && (
        <p>
          {n < 3
            ? t(
                "建议记录满 3 天再总结，更容易看出反复出现的事和心情变化。",
                "Three days of entries make it easier to see recurring themes and changes in mood.",
              )
            : t(
                "可以总结这个月反复出现的事和心情变化。",
                "Review recurring themes and changes in mood this month.",
              )}
        </p>
      )}
      {saved && node.stale && (
        <p>
          {t(
            " 日记有变化，总结可更新 ",
            " Entries changed. The summary can be updated. ",
          )}
        </p>
      )}
      {action}
    </section>
  ) : tab === 1 ? (
    <section className="summaryBlock">
      <div className="between">
        <h2>
          {year}
          {t(" 年总结 ", " annual summary ")}
        </h2>
        {saved && (
          <details className="more reviewMore">
            <summary aria-label={t("更多", "More")}>⋯</summary>
            <div>
              <button
                onClick={(e) => {
                  expand(!full);
                  e.currentTarget.closest("details")?.removeAttribute("open");
                }}
              >
                {full
                  ? t("收起", "Collapse")
                  : t("查看完整总结", "View full summary")}
              </button>
            </div>
          </details>
        )}
      </div>
      {n > 0 && <p className="ready">{ready}</p>}
      {action}
    </section>
  ) : (
    <section className="summaryBlock">
      <h2>{t(" 全部总结 ", " All-time summary ")}</h2>
      {n > 0 && <p className="ready">{ready}</p>}
      {n > 0 && (
        <p>
          {yearSpan[0]}
          {yearSpan.length > 1 ? "–" + yearSpan.at(-1) : ""}
          {saved && node.stale ? t(" · 有新日记", " · New entries") : ""}
          {generated &&
            (node.stale ? t("，", ", ") : " · ") +
              t("上次生成于 ", "Last generated on ") +
              generated}
        </p>
      )}
      {action}
      {!n && (
        <Link className="lineRow" to="/today">
          {t(" 写今天的日记 ", " Write today's entry ")}
          <span>›</span>
        </Link>
      )}
    </section>
  );
  return (
    <div className="periodContent" ref={top}>
      {tab !== 2 && (
        <div className="between period">
          <button
            disabled={busy}
            aria-label={
              tab ? t("上一年", "Previous year") : t("上个月", "Previous month")
            }
            onClick={() => shift(-1)}
          >
            ‹
          </button>
          <label className="picker">
            {t(
              period(id),
              tab
                ? year
                : new Date(month + "-01").toLocaleDateString("en", {
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  }),
            )}
            <input
              type="month"
              disabled={busy}
              aria-label={t("回顾月份", "Review month")}
              value={month}
              onChange={(e) => {
                if (/^\d{4}-\d\d$/.test(e.target.value)) set(e.target.value);
              }}
            />
          </label>
          <button
            disabled={busy}
            aria-label={
              tab ? t("下一年", "Next year") : t("下个月", "Next month")
            }
            onClick={() => shift(1)}
          >
            ›
          </button>
        </div>
      )}
      {tab === 2 && (
        <div className="between period">
          <button disabled aria-label={t("上一周期", "Previous period")}>
            ‹
          </button>
          <strong>
            {yearSpan.length
              ? t(yearSpan[0] + " 年至今", "Since " + yearSpan[0])
              : t("暂无记录", "No entries")}
          </strong>
          <button disabled aria-label={t("下一周期", "Next period")}>
            ›
          </button>
        </div>
      )}
      {n > 0 && <Figures key={id} items={figures} />}
      {n > 0 && (
        <Rhythm
          cells={cells}
          caption={caption}
          columns={columns}
          header={header}
          blanks={blanks}
        />
      )}
      {summary}
      {tab === 0 && !busy && <MonthJournals month={month} />}
      <Next
        title={t(
          "下一步 · " + skipped.length + " 天待整理",
          "Next · " + skipped.length + " days to tidy",
        )}
        rows={skipped.map((p) => ({
          key: p.day,
          text: p.day,
          hint:
            (p.summary.trim() ? t("更新", "Update") : t("生成", "Create")) +
            t(" 整理稿 ›", " draft ›"),
          to: "/today?day=" + p.day + "&summary=1",
        }))}
      />
      {info && <p role="status">{info}</p>}
      {saved &&
        (!tab ? (
          <>
            {first ? <Reading text={first} /> : <Reading text={saved.text} />}
          </>
        ) : tab === 1 && part("年度关键词") ? (
          <>
            <h2>{t("年度关键词", "Keywords")}</h2>
            <Chips
              items={linesOf(part("年度关键词")).flatMap((line) =>
                line.split(/[：:—（(]/)[0]!.split(/[、，,]/),
              )}
            />
          </>
        ) : tab === 1 && !annualPreview ? (
          <Reading text={saved.text} />
        ) : null)}
      {tab !== 2 &&
      saved &&
      timeline.length > 0 &&
      (tab ? annualPreview : first) ? (
        <>
          {tab === 1 && <h2>{t("时间线", "Timeline")}</h2>}
          {timeline.slice(0, tab ? timeline.length : 2).map((line, i) => {
            const match = /(\d{1,2})月(?:(\d{1,2})日)?/.exec(line);
            if (!match || Number(match[1]) < 1 || Number(match[1]) > 12)
              return (
                <div className="lineRow" key={i}>
                  {line}
                </div>
              );
            const m = year + "-" + match[1]!.padStart(2, "0");
            const d = m + "-" + match[2]?.padStart(2, "0");
            if (tab)
              return (
                <button
                  className="lineRow"
                  key={i}
                  disabled={busy}
                  onClick={() => {
                    set(m);
                    switchTab(0);
                  }}
                >
                  {line}
                  <span>›</span>
                </button>
              );
            return days.some((p) => p.day === d) ? (
              <Link className="lineRow" key={i} to={"/today?day=" + d}>
                {line}
                <span>›</span>
              </Link>
            ) : (
              <div key={i} className="lineRow">
                {line}
              </div>
            );
          })}
        </>
      ) : null}
      {annualPreview && part("我的变化") && (
        <Reading text={"## 我的变化\n" + part("我的变化")} />
      )}
      {tab === 2 && n > 0 && (
        <>
          <h2>{t("人生阶段", "Life stages")}</h2>
          {children.map((c) => (
            <button
              className="lineRow"
              key={c.id}
              disabled={busy}
              onClick={() => {
                set(c.days.at(-1)!.day.slice(0, 7));
                switchTab(1);
              }}
            >
              {linesOf(part("人生阶段")).find((line) => line.includes(c.id)) ??
                t(c.id + "年", c.id)}
              <span>›</span>
            </button>
          ))}
        </>
      )}
      <Themes days={days} />
      {tab === 2 && saved && (
        <Reading
          text={
            part("人生阶段")
              ? parts
                  .filter(
                    (p) =>
                      !p.title.startsWith("人生阶段") &&
                      !p.title.includes("反复出现"),
                  )
                  .map((p) => "## " + p.title + "\n" + p.body)
                  .join("\n")
              : saved.text
          }
        />
      )}
      {saved && !tab && first && (
        <>
          <button className="lineRow" onClick={() => expand(!full)}>
            {full
              ? t("收起", "Collapse")
              : t("查看完整总结", "View full summary")}
            <span>›</span>
          </button>
          {full && <Reading text={saved.text} />}
        </>
      )}
      {!tab && past.length > 0 && (
        <>
          <h2>{t(" 那年今日 ", " On this day ")}</h2>
          {past.map((p) => (
            <Link key={p.day} className="lineRow" to={"/today?day=" + p.day}>
              {p.day} · {bodyOf(p).slice(0, 35)}
              <span>›</span>
            </Link>
          ))}
        </>
      )}
      {tab === 1 && full && saved && <Reading text={saved.text} />}
      {tab === 2 && n > 0 && (
        <p className="footnote">
          {t(
            " 点某一年查看年总结。生成时不发送日记原文。 ",
            " Tap a year to view its summary. All-time reviews use annual summaries. ",
          )}
        </p>
      )}
    </div>
  );
}
