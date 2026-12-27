import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db, bodyOf, type Review } from "../infra/db/local";
import { range, shiftDay, weekNumber } from "../domain/dates";
import { dateName } from "./DayHeader";
import {
  build,
  period,
  plan,
  source,
  generate,
  usable,
  weekSource,
} from "../features/review/reviews";
import { config } from "./Model";
import { endpoint, failure } from "../infra/ai/local";
import { ChildSummaries, ReviewCard } from "./ReviewDraft";
import { PeriodText } from "./PeriodText";
import { Themes, sections, linesOf } from "./Reading";
import { Rhythm, levelOf, type Cell } from "./Rhythm";
import {
  Figures,
  Next,
  chars,
  measure,
  streakRow,
  wordFigure,
  type Figure,
} from "./Figures";
import { Weekly } from "./Weekly";
import { NotePrompt } from "./NotePrompt";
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
  const requestedMonth = params.get("month");
  const month =
    requestedMonth && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)
      ? requestedMonth
      : today.slice(0, 7);
  function switchTab(index: number, nextMonth = month) {
    setParams({ tab: ["month", "year", "all"][index]!, month: nextMonth });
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
      <div
        className="segments reviewTabs"
        hidden={weekly ? !!mode : mode === "write"}
      >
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
          month={month}
          editing={mode === "write"}
          openEditor={(open) =>
            setParams({
              tab: ["month", "year", "all"][tab]!,
              month,
              ...(open ? { mode: "write" } : {}),
            })
          }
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
  month,
  switchTab,
  editing,
  openEditor,
  busy,
  lock,
}: {
  today: string;
  tab: number;
  month: string;
  switchTab: (i: number, month?: string) => void;
  editing: boolean;
  openEditor: (open: boolean) => void;
  busy: boolean;
  lock: (busy: boolean) => void;
}) {
  const year = month.slice(0, 4),
    id = [month, year, "all"][tab]!;
  const data = useLiveQuery(async () => ({
    pages: (await db.pages.toArray()).filter((p) => p.entries.length),
    cache: new Map((await db.reviews.toArray()).map((r) => [r.id, r])),
    weeks: await db.weeks.toArray(),
  }));
  const [info, msg] = useState("");
  const controller = useRef<AbortController | null>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    top.current?.closest("main")?.scrollTo(0, 0);
    msg("");
  }, [id]);
  if (!data) return <p>{t(" 正在读取回顾… ", " Loading review… ")}</p>;
  const { pages, cache, weeks } = data;
  const days = pages.filter((p) => id === "all" || p.day.startsWith(id));
  const node = build(id, pages, cache, weeks),
    saved = node.saved;
  const past = pages
    .filter((p) => p.day < today && p.day.slice(5) === today.slice(5))
    .reverse();
  const n = days.length;
  const monthStart = month + "-01";
  const monthEnd = range(monthStart, "month").to;
  function shift(delta: number) {
    const d = new Date(month + "-01");
    d.setUTCMonth(d.getUTCMonth() + delta * (tab ? 12 : 1));
    if (d.getUTCFullYear() > 0 && d.getUTCFullYear() <= 9999)
      switchTab(tab, d.toISOString().slice(0, 7));
  }
  const tasks = plan(node);
  const monthTasks = tasks.filter((t) => t.id.length === 7);
  const skipped = monthTasks
    .flatMap((t) => t.children.flatMap((c) => c.days))
    .filter((p) => !usable(p));
  const blocked = tasks.find(
    (t) => t.id.length === 7 && !t.children.some((c) => c.week?.text.trim()),
  );
  const weekInputs = monthTasks.flatMap((t) =>
    t.children.filter((c) => c.week?.text.trim()),
  );
  const staleWeeks = weekInputs.filter((c) => c.stale);
  async function run(prepare?: () => Promise<Review | undefined | false>) {
    if (prepare) {
      const latest = await prepare();
      if (latest === false) return;
      node.saved = latest;
    }
    if (blocked) {
      msg(
        t(
          periodText(blocked.id) + "没有可用的周记，请先生成或更新。",
          "No usable weekly journal for " +
            periodText(blocked.id) +
            " yet. Create or update it first.",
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
      (weekInputs.length
        ? t(
            "月总结只发送 " + weekInputs.length + " 周的周记。",
            "Monthly summaries only send " +
              weekInputs.length +
              " weekly journal(s). ",
          )
        : "") +
      (staleWeeks.length
        ? t(
            "其中 " + staleWeeks.length + " 周在日记更新后尚未重新生成。",
            staleWeeks.length +
              " week(s) have not been regenerated since their entries changed. ",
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
    const replaced = tasks
      .filter((task) => task.saved)
      .map((task) => periodText(task.id));
    if (
      !confirm(
        (replaced.length
          ? t(
              "将替换以下总结，包含手动修改的内容：",
              "This replaces summaries including your edits for ",
            ) +
            replaced.join(", ") +
            "\n"
          : "") + note,
      )
    )
      return;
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
  const title = [
    t("本月总结", "monthly summary"),
    t("年总结", "annual summary"),
    t("全部总结", "all-time summary"),
  ][tab]!;
  const renderAction = (
    prepare?: () => Promise<Review | undefined | false>,
    connect = true,
  ) =>
    busy ? (
      <button
        className="plain topAction"
        onClick={() => controller.current?.abort()}
      >
        {t("取消生成", "Cancel generation")}
      </button>
    ) : !n ? (
      saved ? (
        <button
          className="plain topAction"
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
                  msg(
                    t("清除失败，请重试。", "Could not clear it. Try again."),
                  ),
                );
          }}
        >
          {t("清除旧总结", "Clear old summary")}
        </button>
      ) : null
    ) : !config.model ? (
      connect ? (
        <Link className="plain topAction" to="/settings?panel=model">
          {t("连接 AI 模型", "Connect AI model")}
        </Link>
      ) : null
    ) : (
      <button
        className="plain topAction"
        aria-label={
          saved && node.stale
            ? title + t("可更新", "can be updated")
            : undefined
        }
        onClick={() => void run(prepare)}
      >
        {!saved
          ? t("生成", "Generate ") + title
          : node.stale
            ? t("更新", "Update ") + title
            : t("重新生成", "Regenerate")}
      </button>
    );
  const parts = sections(saved?.text ?? "");
  const part = (name: string) =>
    parts.find((p) => p.title.startsWith(name))?.body ?? "";
  const timeline = linesOf(part(tab ? "时间线" : "重要的事"));
  const journalTitle = [
    t("月记", "Monthly journal"),
    t("年记", "Annual journal"),
    t("全部总结", "All-time summary"),
  ][tab]!;
  const writeLabel = [
    t("写月记", "Write monthly journal"),
    t("写年记", "Write annual journal"),
    t("写全部总结", "Write all-time summary"),
  ][tab]!;
  const label = [
    t("月记正文", "Monthly journal text"),
    t("年记正文", "Annual journal text"),
    t("全部总结正文", "All-time summary text"),
  ][tab]!;
  if (editing)
    return (
      <PeriodText
        key={id}
        id={id}
        source={source(node)}
        saved={saved}
        disabled={busy}
        label={label}
        title={tab === 2 ? journalTitle : periodText(id) + " · " + journalTitle}
        renderAction={renderAction}
        info={info}
        onBack={() => openEditor(false)}
      />
    );
  const months = Array.from({ length: 12 }, (_, i) => year + "-" + pad(i + 1));
  const yearSpan = [...new Set(days.map((p) => p.day.slice(0, 4)))];
  const generated = saved?.generatedAt
    ? new Date(saved.generatedAt).toLocaleDateString(locale(), {
        month: "long",
        day: "numeric",
      })
    : "";
  const byDay = new Map(days.map((p) => [p.day, p]));
  const m = measure(days);
  const children = node.children;
  const readyCount = children.filter((c) => c.saved).length;
  const usableCount = days.filter(usable).length;
  const ready = !tab
    ? t(
        "本月 " + n + " 天有记录 · " + usableCount + " 天有可用整理稿",
        n + " days recorded · " + usableCount + " with a usable AI draft",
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
  const emptyText = !n
    ? tab === 2
      ? t("还没有记录。", "No entries yet.")
      : t("暂无记录", "No entries")
    : !tab
      ? n < 3
        ? t(
            "建议记录满 3 天再总结，更容易看出反复出现的事和心情变化。",
            "Three days of entries make it easier to see recurring themes and changes in mood.",
          )
        : t(
            "可以总结这个月反复出现的事和心情变化。",
            "Review recurring themes and changes in mood this month.",
          )
      : tab === 1
        ? t(
            "回顾这一年反复出现的事和心情变化。",
            "Review recurring themes and changes in mood this year.",
          )
        : t(
            "回顾这些年的重要的事和心情变化。",
            "Review the important things and changes across these years.",
          );
  const sumOf = (prefix: string) =>
    days
      .filter((p) => p.day.startsWith(prefix))
      .reduce((total, p) => total + chars(p), 0);
  let cells: Cell[] = [],
    columns = 7,
    blanks = 0,
    header: string[] | undefined,
    rowLinks: { label: string; title: string; to: string }[] | undefined,
    caption = "";
  if (!tab) {
    const last = Number(monthEnd.slice(-2));
    blanks = (new Date(monthStart).getUTCDay() + 6) % 7;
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
        to: day <= today || byDay.has(day) ? "/today?day=" + day : undefined,
      };
    });
    header = weekdays();
    const firstWeek = range(monthStart, "week").from;
    rowLinks = Array.from(
      { length: Math.ceil((blanks + last) / columns) },
      (_, i) => {
        const start = shiftDay(firstWeek, i * columns);
        const number = weekNumber(start);
        return {
          label: String(number),
          title: t("第" + number + "周", "Week " + number),
          to: "/review?tab=week&week=" + start,
        };
      },
    );
    caption = t(
      "深浅表示字数 · 点周号看整周，点日期看日记",
      "Rhythm · shade shows entry length. Select a week number or date to open it.",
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
      onClick: () => switchTab(0, key),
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
        onClick: () => switchTab(1, lastDay.day.slice(0, 7)),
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
          rows: days.map((page) => ({
            key: page.day,
            text: dateName(page.day),
            hint: chars(page) + t(" 字 ›", " chars ›"),
            to: "/today?day=" + page.day,
          })),
        },
        wordFigure(m),
        {
          key: "streak",
          value: m.longest + t(" 天", " days"),
          label: t("最长连续", "Longest run"),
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
                  onClick: () => switchTab(0, key),
                };
              }),
            ],
          },
          wordFigure(m),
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
              onClick: () => switchTab(1, c.days.at(-1)!.day.slice(0, 7)),
            })),
          },
          wordFigure(m),
          {
            key: "streak",
            value: m.longest + t(" 天", " days"),
            label: t("最长连续", "Longest run"),
            rows: [streakRow(m)],
          },
        ];
  const summary = saved ? (
    <ReviewCard
      title={journalTitle}
      text={saved.text}
      editLabel={t("编辑", "Edit ") + journalTitle}
      onEdit={() => openEditor(true)}
      meta={[
        generated && t(generated + "更新", "Updated " + generated),
        node.stale && t("总结可更新", "Update available"),
      ]
        .filter(Boolean)
        .join(" · ")}
    />
  ) : (
    <NotePrompt
      title={
        !tab
          ? t("我的月记", "My monthly journal")
          : tab === 1
            ? t("我的年记", "My annual journal")
            : t("全部总结", "All-time summary")
      }
      writeLabel={writeLabel}
      onWrite={() => openEditor(true)}
      ready={n > 0 ? ready : undefined}
      empty={emptyText}
    />
  );
  const periodActions = (
    <div className="periodActions">
      {renderAction(undefined, false)}
      {info && <p role="status">{info}</p>}
    </div>
  );
  const weekGroups = new Map<string, typeof days>();
  for (const p of days) {
    const start = range(p.day, "week").from;
    if (!weekGroups.has(start)) weekGroups.set(start, []);
    weekGroups.get(start)!.push(p);
  }
  const weekMap = new Map(weeks.map((w) => [w.start, w]));
  const childSummaries =
    tab === 0 ? (
      <ChildSummaries
        title={t("周记", "Weekly journals")}
        rows={[...weekGroups].map(([start, list]) => {
          const week = weekMap.get(start);
          return {
            key: start,
            label: t(`第${weekNumber(start)}周`, `Week ${weekNumber(start)}`),
            text: week?.text,
            hint: week
              ? week.source !== weekSource(list)
                ? t("周记可更新", "Journal can be updated")
                : t("尚未生成", "Not generated")
              : t("尚未生成", "Not generated"),
            to: "/review?tab=week&week=" + start,
          };
        })}
      />
    ) : tab === 1 ? (
      <ChildSummaries
        title={t("月记", "Monthly journals")}
        rows={months
          .filter((key) => days.some((p) => p.day.startsWith(key)))
          .map((key) => {
            const review = cache.get(key);
            return {
              key,
              label: periodText(key),
              text: review?.text,
              hint: review
                ? node.children.find((c) => c.id === key)?.stale
                  ? t("月记可更新", "Journal can be updated")
                  : t("尚未生成", "Not generated")
                : t("尚未生成", "Not generated"),
              to: "/review?tab=month&month=" + key,
            };
          })}
      />
    ) : (
      <ChildSummaries
        title={t("年总结", "Annual summaries")}
        rows={yearSpan.map((key) => {
          const review = cache.get(key);
          return {
            key,
            label: periodText(key),
            text: review?.text,
            hint: review
              ? node.children.find((c) => c.id === key)?.stale
                ? t("年总结可更新", "Summary can be updated")
                : t("尚未生成", "Not generated")
              : t("尚未生成", "Not generated"),
            onClick: () => switchTab(1, key + "-01"),
          };
        })}
      />
    );
  const rhythm = (
    <Rhythm
      cells={cells}
      caption={caption}
      columns={columns}
      header={header}
      blanks={blanks}
      rowLinks={rowLinks}
    />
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
                if (e.target.value) switchTab(tab, e.target.value);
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
      {periodActions}
      {n > 0 && <Figures key={id} items={figures} />}
      {(tab === 0 || n > 0) && rhythm}
      {summary}
      {childSummaries}
      {tab === 2 && !n && (
        <Link className="lineRow" to="/today">
          {t(" 写今天的日记 ", " Write today's entry ")}
          <span>›</span>
        </Link>
      )}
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
      {tab !== 2 && saved && timeline.length > 0 ? (
        <>
          {tab === 1 && <h2>{t("时间线", "Timeline")}</h2>}
          {timeline.map((line, i) => {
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
                  onClick={() => switchTab(0, m)}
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
      <Themes days={days} />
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
