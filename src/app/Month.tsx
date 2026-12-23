import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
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
      msg(period(blocked.id) + "没有可用的每日 AI 整理稿，请先生成或更新。");
      return;
    }

    const missing = tasks.slice(0, -1).filter((t) => !t.saved);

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
          (pendingDays.length
            ? "月总结只发送 " +
              (pendingDays.length - skipped.length) +
              " 天的每日 AI 整理稿和日期。"
            : "") +
          (skipped.length
            ? "将跳过 " + skipped.length + " 天缺失或过期的整理稿。"
            : "") +
          (tab > 0 ? "年总结只读取月总结。" : "") +
          (tab === 2 ? "全部总结只读取年总结。" : "") +
          "不会发送日记原文。" +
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
      className={tab ? "primary" : "soft"}
      onClick={() => void run()}
    >
      {!saved ? "生成" + title : node.stale ? "更新" + title : "重新生成"}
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
    ? new Date(saved.generatedAt).toLocaleDateString("zh-CN", {
        month: "long",
        day: "numeric",
      })
    : "";
  return (
    <div className={"recap " + ["byMonth", "byYear", "byAll"][tab]} ref={top}>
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
      <Stats days={days} monthly={!tab} />
      {!tab ? (
        <div className="monthly">
          <h2>本月 AI 总结</h2>
          {!saved && (
            <>
              <p>
                {n < 3
                  ? "建议记录满 3 天再总结，更容易看出反复出现的事和心情变化。"
                  : "可以总结这个月反复出现的事和心情变化。"}
              </p>
              <div
                className="progress"
                role="progressbar"
                aria-label="本月记录进度"
                aria-valuenow={Math.min(3, n)}
                aria-valuemax={3}
              >
                <div style={{ width: Math.min(100, (n / 3) * 100) + "%" }} />
              </div>
              <p>
                已记录 {n}
                {n < 3 ? " / 3" : ""} 天
              </p>
            </>
          )}
          {saved && node.stale && <p>日记有变化，总结可更新</p>}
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
                {i + 1}月
              </button>
            ))}
          </div>
          <div className="between monthDetail">
            <div>
              <strong>{Number(month.slice(5))}月</strong> · {selectedDays}{" "}
              天有记录
            </div>
            <button
              disabled={busy}
              className="soft"
              onClick={() => switchTab(0)}
            >
              查看月总结 ›
            </button>
          </div>
          <div className="between annualTitle">
            <h2>{year} 年总结</h2>
            {action}
          </div>
        </>
      ) : (
        <div className="allAction">
          {n > 0 && (
            <p>
              {yearSpan[0]}
              {yearSpan.length > 1 ? "–" + yearSpan.at(-1) : ""}
              {saved && node.stale ? " · 有新日记" : ""}
              {generated &&
                (node.stale ? "，" : " · ") + "上次生成于 " + generated}
            </p>
          )}
          {action}
          {!n && (
            <Link className="lineRow" to="/today">
              写今天的日记<span>›</span>
            </Link>
          )}
        </div>
      )}
      {skipped.length > 0 && (
        <details className="missingDays">
          <summary>{skipped.length} 天的整理稿待生成或更新 ›</summary>
          {skipped.map((p) => (
            <Link
              className="lineRow"
              key={p.day}
              to={"/today?day=" + p.day + "&summary=1"}
            >
              {p.day}
              <span>{p.summary.trim() ? "更新" : "生成"}整理稿 ›</span>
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
            <h2>年度关键词</h2>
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
          {tab === 1 && <h2>时间线</h2>}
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
          <h2>人生阶段</h2>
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
      {saved && !tab && first && (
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
          <Distribution month={month} days={days} />
          <h2>那年今日</h2>
          {!past.length && (
            <p className="anniversary">
              往年的 {dateName(today)}{" "}
              还没有记录。今天写下的内容，明年会出现在这里。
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
          <summary aria-label="更多">⋯</summary>
          <div>
            <button
              onClick={(e) => {
                expand(!full);
                e.currentTarget.closest("details")?.removeAttribute("open");
              }}
            >
              {full ? "收起" : "查看完整总结"}
            </button>
          </div>
        </details>
      )}
      {tab === 1 && full && saved && <Reading text={saved.text} />}
      {tab === 2 && n > 0 && (
        <p className="footnote">点某一年查看年总结。生成时不发送日记原文。</p>
      )}
    </div>
  );
}
function compact(n: number) {
  return n < 10000 ? String(n) : Number((n / 10000).toFixed(1)) + "万";
}
function Stats({ days, monthly }: { days: Page[]; monthly: boolean }) {
  let longest = 0,
    streak = 0,
    last = 0,
    original = 0,
    summary = 0;
  for (const page of days) {
    const time = Date.parse(page.day);
    streak = time - last === 86400000 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    last = time;
    original += Array.from(bodyOf(page)).length;
    summary += Array.from(page.summary).length;
  }
  const a = compact(original),
    b = compact(summary);
  return (
    <div className="stats">
      <section>
        <h2>
          <b>{days.length}</b> 天有记录
        </h2>
      </section>
      <section className="wordStats">
        <b
          style={{
            fontSize:
              "min(24px," +
              174 /
                (a.length +
                  b.length +
                  2 +
                  (a.includes("万") ? 1 : 0) +
                  (b.includes("万") ? 1 : 0)) +
              "cqi)",
          }}
        >
          <span>{a}</span>
          <span>+ {b}</span>
        </b>
        原文 + AI 字数
      </section>
      <section>
        <b>{longest}</b>
        {monthly ? "天连续" : "天最长连续"}
      </section>
    </div>
  );
}
function Distribution({ days, month }: { days: Page[]; month: string }) {
  const last = Number(range(month + "-01", "month").to.slice(-2));
  const recorded = new Set(days.map((p) => Number(p.day.slice(-2))));
  return (
    <div className="distribution">
      <h3>记录分布</h3>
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
          <span key={d}>{d}日</span>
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
