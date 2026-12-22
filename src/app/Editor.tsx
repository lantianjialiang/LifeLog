import { DayHeader } from "./DayHeader";
import { Summary } from "./Summary";
import { useState, useEffect, useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { z } from "zod";
import {
  db,
  blank,
  save,
  draft,
  type Page,
  type Content,
  type Draft,
} from "../infra/db/local";
export function Editor({
  initial,
  today,
  pages,
}: {
  initial: string | null;
  today: string;
  pages: Page[];
}) {
  const [day, set] = useState(z.iso.date().safeParse(initial).data ?? today);
  const data = useLiveQuery(
    async () => ({
      page: await db.pages.get(day),
      saved: await db.drafts.get(day),
      history: await db.history.where("day").equals(day).reverse().toArray(),
      day,
    }),
    [day],
  );
  return (
    <>
      <DayHeader day={day} today={today} set={set} pages={pages} />
      {data?.day === day ? <Form key={day} {...data} /> : <p>加载中…</p>}
    </>
  );
}
function Form({
  day,
  page,
  saved,
  history,
}: {
  day: string;
  page?: Page;
  saved?: Draft;
  history: Page[];
}) {
  const [base, setBase] = useState(page);
  const data = base ?? blank(day);
  const entry = saved ? undefined : page?.entries[0];
  const [text, setText] = useState(saved?.text ?? entry?.text ?? "");
  const [index, edit] = useState(saved?.index ?? (entry ? 0 : -1));
  const [info, msg] = useState(
    saved ? "已恢复草稿" : entry ? "已载入当天日记" : "",
  );
  const [busy, lock] = useState(false);
  const token = useRef(saved?.token);
  const queue = useRef(Promise.resolve());
  const pending = useRef<(() => void) | undefined>(undefined);
  const input = useRef<HTMLTextAreaElement>(null);
  const mood = text.match(/^心情：(开心|平静|疲惫|烦躁)\n/)?.[1];
  function selectMood(value: string) {
    const body = mood ? text.slice(6) : text;
    change(mood === value ? body : "心情：" + value + "\n" + body);
    input.current?.focus();
  }
  const version = base?.version ?? 0;
  function change(value: string, i = index) {
    setText(value);
    edit(i);
    msg("正在保存草稿…");
    pending.current = () => {
      pending.current = undefined;
      queue.current = queue.current
        .then(async () => {
          const next = crypto.randomUUID();
          await draft(
            { day, base: version, index: i, text: value, token: next },
            token.current,
          );
          token.current = value ? next : undefined;
          if (!pending.current) msg(value ? "草稿已保存" : "");
        })
        .catch(() => msg("草稿保存失败，请复制内容并检查空间或其他标签页。"));
    };
  }
  useEffect(() => {
    const timer = setTimeout(() => pending.current?.(), 500);
    return () => clearTimeout(timer);
  }, [text, index]);
  useEffect(() => {
    const flush = () => pending.current?.();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
  async function commit(next: Content) {
    lock(true);
    pending.current = undefined;
    try {
      await queue.current;
      const updated = await save(next, version, token.current);
      token.current = undefined;
      setBase(updated);
      edit(-1);
      setText("");
      msg("本地已保存");
    } catch {
      msg("保存失败，请保留输入，检查空间或其他标签页的修改。");
    } finally {
      lock(false);
    }
  }
  function update() {
    if (new TextEncoder().encode(text).byteLength > 400 * 1024) {
      msg("单条超过 400 KiB，请拆分后保存。");
      return;
    }
    const entries = data.entries.slice();
    if (entries.length) entries[0] = { text, at: entries[0]!.at };
    else entries.push({ text, at: new Date().toISOString() });
    void commit({ ...data, entries, stale: !!data.summary });
  }
  const inactive = busy || !!text || index >= 0;
  return (
    <>
      <section className="composer">
        <h2>今天过得怎么样？</h2>
        <div className="moods">
          {["开心", "平静", "疲惫", "烦躁"].map((value) => (
            <button
              key={value}
              disabled={busy}
              aria-pressed={mood === value}
              onClick={() => selectMood(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <textarea
          ref={input}
          aria-label="日记原文"
          placeholder="写点什么都可以，一句话也算。"
          value={text}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
        />
        <div className="topics">
          {["今天的小确幸", "让我在意的事"].map((topic) => (
            <button
              disabled={busy}
              key={topic}
              onClick={() => {
                change(
                  text +
                    (text && !text.endsWith("\n") ? "\n" : "") +
                    topic +
                    "：",
                );
                input.current?.focus();
              }}
            >
              {topic}
            </button>
          ))}
        </div>
        <div className="bar">
          <span className="count">
            <span role="status">{info || "内容会自动保存"}</span> ·{" "}
            {Array.from(text).length} 字
          </span>
          <button
            hidden={!text}
            className="primary"
            disabled={busy || !text.trim()}
            onClick={update}
          >
            {index < 0 ? "保存日记" : "保存修改"}
          </button>
          {index >= 0 && (
            <button disabled={busy} onClick={() => change("", -1)}>
              取消修改
            </button>
          )}
        </div>
      </section>
      <div className="records">
        {data.entries.length > 0 && (
          <h2 className="timeline">
            当天记录 <span>{data.entries.length}</span>
          </h2>
        )}
        {data.entries.map((item, i) => (
          <article className="entry" key={i}>
            <div className="bar">
              <time>
                {new Date(item.at).toLocaleTimeString("zh-CN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              <button
                disabled={inactive}
                onClick={() => {
                  change(item.text, i);
                  input.current?.focus();
                }}
              >
                编辑
              </button>
              <button
                disabled={inactive}
                onClick={() => {
                  if (confirm("移至历史记录？可以恢复。"))
                    void commit({
                      ...data,
                      entries: data.entries.filter((_, j) => j !== i),
                      stale: !!data.summary,
                    });
                }}
              >
                移除
              </button>
            </div>
            <div className="prose">{item.text}</div>
          </article>
        ))}
        {history.length > 0 && (
          <details>
            <summary>历史版本 · {history.length}（最多 3 份）</summary>
            {history.map((p) => (
              <article key={p.version}>
                <time>{new Date(p.updated).toLocaleString()}</time>
                <div className="prose">
                  {p.entries.map((e) => e.text).join("\n\n")}
                </div>
                <p>{p.summary}</p>
                <button
                  disabled={inactive}
                  onClick={() => {
                    if (confirm("恢复当天原文和总结？当前版本会保留在历史中。"))
                      void commit(p);
                  }}
                >
                  恢复此版本
                </button>
              </article>
            ))}
          </details>
        )}
      </div>
      <Summary key={version} data={data} disabled={inactive} commit={commit} />
    </>
  );
}
