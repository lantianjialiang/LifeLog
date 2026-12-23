import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db, bodyOf, type Page } from "../infra/db/local";
import { range } from "../domain/dates";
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
import { Reading, Chips, sections, linesOf, themes, tagsOf } from "./Reading";

import { Stats } from "./Stats";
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
        {t(" 清除旧总结 ", " Clear old summary ")}
      </button>
    ) : (
      <p>{t(" 暂无记录 ", " No entries ")}</p>
    )
  ) : !config.model ? (
    <Link className="btn soft" to="/settings">
      {t(" 连接 AI 模型 ", " Connect AI model ")}
    </Link>
  ) : (
    <button
      aria-label={
        saved && node.stale ? title + t("可更新", "can be updated") : undefined
      }
      className={tab ? "primary" : "soft"}
      onClick={() => void run()}
    >
      {!saved
        ? t("生成", "Generate ") + title
        : node.stale
          ? t("更新", "Update") + title
          : t("重新生成", "Regenerate")}
    </button>
  );
  const first = part("本月一句话");
  const timeline = linesOf(part(tab ? "时间线" : "重要的事"));
  const annualPreview = tab === 1 && !!(part("年度关键词") || timeline.length);
  const months = Array.from(
    { length: 12 },
    (_, i) => year + "-" + String(i + 1).padStart(2, "0"),
  );
  const recurring = tab === 2 ? themes(days) : [];
  const selectedDays = days.filter((p) => p.day.startsWith(month)).length;
  const yearSpan = [...new Set(days.map((p) => p.day.slice(0, 4)))];
  const generated = saved?.generatedAt
    ? new Date(saved.generatedAt).toLocaleDateString(locale(), {
        month: "long",
        day: "numeric",
      })
    : "";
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
      <Stats days={days} monthly={!tab} />
      {!tab ? (
        <div className="monthly">
          <h2>{t(" 本月 AI 总结 ", " Monthly AI summary ")}</h2>
          {!saved && (
            <>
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
              <div
                className="progress"
                role="progressbar"
                aria-label={t("本月记录进度", "Monthly diary progress")}
                aria-valuenow={Math.min(3, n)}
                aria-valuemax={3}
              >
                <div style={{ width: Math.min(100, (n / 3) * 100) + "%" }} />
              </div>
              <p>
                {t(" 已记录 ", " Recorded ")}
                {n}
                {n < 3 ? " / 3" : ""}
                {t(" 天 ", " days ")}
              </p>
            </>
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
        </div>
      ) : tab === 1 ? (
        <>
          <div className="monthGrid">
            {months.map((m, i) => (
              <button
                key={m}
                disabled={busy}
                aria-pressed={month === m}
                className={
                  days.some((p) => p.day.startsWith(m)) ? "marked" : ""
                }
                onClick={() => set(m)}
              >
                {t(
                  i + 1 + "月",
                  new Date(m + "-01").toLocaleDateString("en", {
                    month: "short",
                    timeZone: "UTC",
                  }),
                )}
              </button>
            ))}
          </div>
          <div className="between monthDetail">
            <div>
              <strong>
                {t(
                  Number(month.slice(5)) + "月",
                  new Date(month + "-01").toLocaleDateString("en", {
                    month: "long",
                    timeZone: "UTC",
                  }),
                )}
              </strong>{" "}
              · {selectedDays} {t(" 天有记录 ", " days recorded ")}
            </div>
            <button
              disabled={busy}
              className="soft"
              onClick={() => switchTab(0)}
            >
              {t(" 查看月总结 › ", " View month › ")}
            </button>
          </div>
          <div className="between annualTitle">
            <h2>
              {year}
              {t(" 年总结 ", " annual summary ")}
            </h2>
            {action}
          </div>
        </>
      ) : (
        <div className="allAction">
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
        </div>
      )}
      {skipped.length > 0 && (
        <details className="missingDays">
          <summary>
            {skipped.length}
            {t(
              " 天的整理稿待生成或更新 › ",
              " daily drafts to create or update › ",
            )}
          </summary>
          {skipped.map((p) => (
            <Link
              className="lineRow"
              key={p.day}
              to={"/today?day=" + p.day + "&summary=1"}
            >
              {p.day}
              <span>
                {p.summary.trim() ? t("更新", "Update") : t("生成", "Create")}
                {t(" 整理稿 › ", " daily draft › ")}
              </span>
            </Link>
          ))}
        </details>
      )}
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
          {node.children.map((c) => (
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
          <h2>{t("反复出现的主题", "Recurring themes")}</h2>
          {recurring.length ? (
            <Chips items={recurring} />
          ) : (
            <p>
              {t(
                " 暂无至少两天出现的标签 ",
                " No tags appear on multiple days yet. ",
              )}
            </p>
          )}
          {saved && (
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
        </>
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
      {!tab && (
        <>
          <Distribution month={month} days={days} />
          <h2>{t(" 那年今日 ", " On this day ")}</h2>
          {!past.length && (
            <p className="anniversary">
              {t(" 往年的 ", " There are no past entries for ")}
              {dateName(today)}{" "}
              {t(
                " 还没有记录。今天写下的内容，明年会出现在这里。 ",
                " . Today's entry will appear here next year. ",
              )}
            </p>
          )}
          {past.map((p) => (
            <Link key={p.day} className="lineRow" to={"/today?day=" + p.day}>
              {p.day} · {bodyOf(p).slice(0, 35)}
              <span>›</span>
            </Link>
          ))}
        </>
      )}
      {tab === 1 && saved && (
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
function Distribution({ days, month }: { days: Page[]; month: string }) {
  const last = Number(range(month + "-01", "month").to.slice(-2));
  const recorded = new Set(days.map((p) => Number(p.day.slice(-2))));
  return (
    <div className="distribution">
      <h3>{t(" 记录分布 ", " Diary activity ")}</h3>
      <div className="bars">
        {Array.from({ length: last }, (_, i) => {
          const day = month + "-" + String(i + 1).padStart(2, "0");
          return (
            <Link
              key={day}
              aria-label={day}
              title={dateName(day)}
              className={recorded.has(i + 1) ? "filled" : ""}
              to={"/today?day=" + day}
            />
          );
        })}
      </div>
      <div className="ticks">
        {[1, 11, 21, last].map((d) => (
          <span key={d}>{t(d + "日", String(d))}</span>
        ))}
      </div>
      <div className="desktop">
        {[
          ...new Set(days.flatMap((p) => (p.stale ? [] : tagsOf(p.summary)))),
        ].map((tag) => (
          <span key={tag}>#{tag} </span>
        ))}
      </div>
    </div>
  );
}
