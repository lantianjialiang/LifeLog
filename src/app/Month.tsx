import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db, bodyOf, type Page } from "../infra/db/local";
import { range } from "../domain/dates";
import { dateName } from "./DayHeader";
import { config } from "./Model";
import { endpoint, failure } from "../infra/ai/local";
import { build, period, plan, generate } from "../features/review/reviews";
import { Reading, Chips, sections, linesOf, themes, tagsOf } from "./Reading";

export function Month({ today }: { today: string }) {
  const [month, set] = useState(today.slice(0, 7));
  const [tab, switchTab] = useState(0);
  const year = month.slice(0, 4),
    id = [month, year, "all"][tab]!;
  const data = useLiveQuery(async () => ({
    pages: (await db.pages.toArray()).filter((p) => p.entries.length),
    cache: new Map((await db.reviews.toArray()).map((r) => [r.id, r])),
  }));
  const [busy, lock] = useState(false),
    [info, msg] = useState(""),
    [full, expand] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    top.current?.closest("main")?.scrollTo(0, 0);
    expand(false);
    msg("");
  }, [id]);
  if (!data) return <p>正在读取回顾…</p>;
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
    set(d.toISOString().slice(0, 7));
  }
  async function run() {
    const tasks = plan(node);
    const missing = tasks.slice(0, -1).filter((t) => !t.saved);
    const requestedMonths = tasks.filter((t) => t.id.length === 7);
    const note =
      (missing.length
        ? "缺少 " +
          missing.map((x) => period(x.id)).join("、") +
          " 的总结，需先补生成。\n"
        : "") +
      (tasks.length > 1
        ? "将依次生成或更新 " +
          tasks.map((t) => period(t.id)).join("、") +
          "，共 " +
          tasks.length +
          " 次请求。\n"
        : "");
    if (
      !confirm(
        note +
          (requestedMonths.length ? "月总结将发送相应月份的日记原文。" : "") +
          (tab ? "年总结只发送月总结，全部总结只发送年总结。" : "") +
          "\n确认使用 " +
          endpoint(config.base) +
          " 生成" +
          period(id) +
          "总结？",
      )
    )
      return;
    lock(true);
    const c = new AbortController();
    controller.current = c;
    try {
      for (const [i, t] of tasks.entries()) {
        msg(
          "正在生成" + period(t.id) + "总结 · " + (i + 1) + "/" + tasks.length,
        );
        const timer = setTimeout(() => c.abort("timeout"), 120000);
        try {
          await generate(t, config, c.signal);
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
  const title = ["本月总结", "年总结", "全部总结"][tab]!;
  const action = busy ? (
    <button onClick={() => controller.current?.abort()}>取消生成</button>
  ) : !n ? (
    saved ? (
      <button
        className="soft"
        onClick={() => {
          if (confirm("已无日记，清除这份旧总结？"))
            void db.reviews.delete(id).catch(() => msg("清除失败，请重试。"));
        }}
      >
        清除旧总结
      </button>
    ) : (
      <p>暂无记录</p>
    )
  ) : !config.model ? (
    <Link className="btn soft" to="/settings">
      连接 AI 模型
    </Link>
  ) : (
    <button
      aria-label={saved && node.stale ? title + "可更新" : undefined}
      className={tab && saved && node.stale ? "primary" : "soft"}
      onClick={() => void run()}
    >
      {!saved
        ? "生成" + title
        : node.stale
          ? tab
            ? "更新"
            : "总结可更新"
          : "重新生成"}
    </button>
  );
  const first = part("本月一句话");
  const timeline = linesOf(part(tab ? "时间线" : "重要的事"));
  const months = Array.from(
    { length: 12 },
    (_, i) => year + "-" + String(i + 1).padStart(2, "0"),
  );
  const recurring = tab === 2 ? themes(days) : [];
  return (
    <div className="recap" ref={top}>
      <div className="segments">
        {["月", "年", "全部"].map((name, i) => (
          <button
            key={name}
            disabled={busy}
            aria-pressed={tab === i}
            onClick={() => switchTab(i)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab !== 2 && (
        <div className="between period">
          <button
            className="soft"
            disabled={busy}
            aria-label={tab ? "上一年" : "上个月"}
            onClick={() => shift(-1)}
          >
            ‹
          </button>
          <label className="picker">
            {period(id)}
            <input
              type="month"
              disabled={busy}
              aria-label="回顾月份"
              value={month}
              onChange={(e) => {
                if (/^\d{4}-\d\d$/.test(e.target.value)) set(e.target.value);
              }}
            />
          </label>
          <button
            className="soft"
            disabled={busy}
            aria-label={tab ? "下一年" : "下个月"}
            onClick={() => shift(1)}
          >
            ›
          </button>
        </div>
      )}
      {!tab ? (
        <>
          <MonthGrid days={days} month={month} />
          <p>记录 {n} 天 · 点日期看当天日记</p>
          <div className="between">
            <h2>本月总结</h2>
            {action}
          </div>
        </>
      ) : tab === 1 ? (
        <>
          <div className="monthGrid">
            {months.map((m, i) => (
              <button
                key={m}
                className={cache.has(m) ? "marked" : ""}
                disabled={busy}
                onClick={() => {
                  set(m);
                  switchTab(0);
                }}
              >
                {i + 1}月
              </button>
            ))}
          </div>
          <p>
            记录 {n} 天 · 已有 {months.filter((m) => cache.has(m)).length}{" "}
            个月总结（浅蓝）
          </p>
        </>
      ) : (
        <p>
          记录 {n} 天{" "}
          {n > 0 &&
            " · " +
              days[0]!.day.slice(0, 4) +
              "–" +
              days[n - 1]!.day.slice(0, 4)}
        </p>
      )}
      {tab > 0 && (!saved || node.stale || busy) && (
        <div className="between updateBox">
          {saved ? (n ? "记录有变化，总结可更新" : "已无记录") : title}
          {action}
        </div>
      )}
      {tab === 2 && !n && (
        <Link className="lineRow" to="/today">
          写今天的日记<span>›</span>
        </Link>
      )}
      {info && <p role="status">{info}</p>}
      {saved &&
        (!tab ? (
          <>
            {first ? <Reading text={first} /> : <Reading text={saved.text} />}
          </>
        ) : tab === 1 && part("年度关键词") ? (
          <>
            <h2>年度关键词</h2>
            <Chips
              items={linesOf(part("年度关键词")).flatMap((line) =>
                line.split(/[：:—（(]/)[0]!.split(/[、，,]/),
              )}
            />
          </>
        ) : tab === 1 ? (
          <Reading text={saved.text} />
        ) : null)}
      {tab !== 2 &&
      saved &&
      timeline.length > 0 &&
      (tab ? part("年度关键词") : first) ? (
        <>
          {tab === 1 && <h2>时间线</h2>}
          {timeline.slice(0, tab ? timeline.length : 2).map((line, i) => {
            const match = /(\d{1,2})月(?:(\d{1,2})日)?/.exec(line);
            if (!match)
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
      {tab === 1 && part("年度关键词") && part("我的变化") && (
        <Reading text={"## 我的变化\n" + part("我的变化")} />
      )}
      {tab === 2 && n > 0 && (
        <>
          <h2>人生阶段</h2>
          {node.children.map((c) => (
            <button
              className="lineRow"
              key={c.id}
              disabled={busy}
              onClick={() => {
                set(c.id + "-01");
                switchTab(1);
              }}
            >
              {linesOf(part("人生阶段")).find((line) => line.includes(c.id)) ??
                c.id + "年"}
              <span>›</span>
            </button>
          ))}
          <h2>反复出现的主题</h2>
          {recurring.length ? (
            <Chips items={recurring} />
          ) : (
            <p>暂无至少两天出现的标签</p>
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
      {saved && ((!tab && first) || (tab === 1 && part("年度关键词"))) && (
        <>
          <button className="lineRow" onClick={() => expand(!full)}>
            {full ? "收起" : "查看完整总结"}
            <span>›</span>
          </button>
          {full && <Reading text={saved.text} />}
        </>
      )}
      {!tab && (
        <>
          <div className="lineRow">
            那年今日 · {dateName(today)}
            <span>{!past.length && "暂无"}</span>
          </div>
          {past.map((p) => (
            <Link key={p.day} className="lineRow" to={"/today?day=" + p.day}>
              {p.day} · {bodyOf(p).slice(0, 35)}
              <span>›</span>
            </Link>
          ))}
        </>
      )}
      {tab > 0 && saved && !node.stale && !busy && (
        <details className="more reviewMore">
          <summary aria-label="更多">⋯</summary>
          <div>{action}</div>
        </details>
      )}
      {tab === 2 && n > 0 && (
        <p className="footnote">点某一年查看年总结。全部总结只读取年总结。</p>
      )}
    </div>
  );
}
function MonthGrid({ days, month }: { days: Page[]; month: string }) {
  const start = month + "-01",
    last = Number(range(start, "month").to.slice(-2));
  const offset = (new Date(start).getUTCDay() + 6) % 7;
  return (
    <>
      <div className="dayGrid">
        {[..."一二三四五六日"].map((x) => (
          <small key={x}>{x}</small>
        ))}
        {Array.from({ length: last }, (_, i) => {
          const day = month + "-" + String(i + 1).padStart(2, "0");
          return (
            <Link
              key={day}
              aria-label={day}
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              className={days.some((p) => p.day === day) ? "marked" : ""}
              to={"/today?day=" + day}
            >
              {i + 1}
            </Link>
          );
        })}
      </div>
      <div className="desktop">
        <div className="stats">
          <section>
            <h2>{days.length} 天有记录</h2>
          </section>
          <section className="wordStats">
            <b>
              <span>
                {days.reduce((a, p) => a + Array.from(bodyOf(p)).length, 0)}
              </span>
              <span>
                + {days.reduce((a, p) => a + Array.from(p.summary).length, 0)}
              </span>
            </b>
            原文 + AI 字数
          </section>
        </div>
        {[
          ...new Set(days.flatMap((p) => (p.stale ? [] : tagsOf(p.summary)))),
        ].map((tag) => (
          <span key={tag}>#{tag} </span>
        ))}
      </div>
    </>
  );
}
