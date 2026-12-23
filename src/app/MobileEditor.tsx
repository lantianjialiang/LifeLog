import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  blank,
  bodyOf,
  discard,
  save,
  withBody,
  type Content,
  type Page,
  type Draft,
} from "../infra/db/local";
import { request, failure } from "../infra/ai/local";
import { config } from "./Model";
import { DiaryActions } from "./DiaryActions";
import { dateName, weekday } from "./DayHeader";
import { Reading } from "./Reading";
import { useGrowingTextarea } from "./useGrowingTextarea";

export function MobileEditor({
  day,
  today,
  page,
  saved,
  select,
  fromCalendar,
  focus,
}: {
  day: string;
  today: string;
  page?: Page;
  saved?: Draft;
  select: (day: string) => void;
  fromCalendar: boolean;
  focus?: boolean;
}) {
  const navigate = useNavigate();
  const back = "/calendar?day=" + day;
  const [base, setBase] = useState(page);
  const current = useRef(page),
    token = useRef(saved?.token);
  const [text, setText] = useState(saved?.text ?? bodyOf(page ?? blank(day)));
  const [info, msg] = useState(
    saved ? "已恢复草稿" : page ? "已自动保存" : "内容会自动保存",
  );
  const [mode, view] = useState<"write" | "original" | "summary">(
    fromCalendar ? "summary" : "write",
  );
  const [history, showHistory] = useState(false);
  const [editing, edit] = useState<string | null>(null);
  const [status, tell] = useState("");
  const [busy, lock] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef<(() => void) | null>(null);
  const input = useGrowingTextarea(text);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.closest("main")?.scrollTo(0, 0);
  }, [mode, history]);
  useEffect(() => {
    if (focus) {
      input.current?.focus();
      input.current?.setSelectionRange(text.length, text.length);
    }
  }, [focus, input]);
  useEffect(() => {
    const flush = () => pending.current?.();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      flush();
      ctrl.current?.abort();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
  async function write(next: Content) {
    const updated = await save(
      next,
      current.current?.version ?? 0,
      token.current,
    );
    token.current = undefined;
    current.current = updated;
    setBase(updated);
  }
  function change(value: string) {
    setText(value);
    pending.current = null;
    if (!value.trim()) {
      msg(
        current.current
          ? "原文未删除，请从右上角更多菜单删除"
          : "内容会自动保存",
      );
      return;
    }
    if (new TextEncoder().encode(value).length > 409600) {
      msg("超过 400 KiB，未保存");
      return;
    }
    msg("正在保存…");
    const flush = () => {
      if (pending.current !== flush) return;
      pending.current = null;
      queue.current = queue.current
        .then(async () => {
          const data = current.current ?? blank(day);
          if (token.current || value !== bodyOf(data))
            await write(withBody(data, value));
          if (!pending.current) msg("已自动保存");
        })
        .catch(() => msg("保存失败，请复制原文并检查空间或其他标签页。"));
    };
    pending.current = flush;
    setTimeout(flush, 500);
  }
  async function open() {
    if (saved && token.current && !pending.current) change(text);
    pending.current?.();
    await queue.current;
    if (text.trim() && text !== bodyOf(current.current ?? blank(day))) return;
    if (!current.current) {
      msg("先写一点日记，再整理");
      return;
    }
    setText(bodyOf(current.current));
    view("summary");
    tell("");
    if (!current.current.summary && config.model)
      void generate(current.current);
  }
  async function generate(data: Page) {
    const c = new AbortController();
    ctrl.current = c;
    const timer = setTimeout(() => c.abort("timeout"), 90000);
    lock(true);
    tell("正在整理日记…");
    try {
      const summary = await request(config, c.signal, {
        day,
        entries: [bodyOf(data)],
      });
      await write({ ...data, summary, stale: false });
      tell("");
    } catch (e) {
      tell(failure(e, c.signal));
    } finally {
      clearTimeout(timer);
      lock(false);
    }
  }
  async function commit(next: Content) {
    lock(true);
    try {
      await write(next);
      setText(bodyOf(next));
      edit(null);
      showHistory(false);
      tell("已保存");
    } catch {
      tell("保存失败，请检查存储空间或其他页面的修改。");
    } finally {
      lock(false);
    }
  }
  const hasDraft = fromCalendar && !!saved;
  const menu = base && (
    <details className="more">
      <summary aria-label="更多">⋯</summary>
      <div
        onClick={(e) =>
          e.currentTarget.closest("details")?.removeAttribute("open")
        }
      >
        <button
          disabled={
            busy ||
            hasDraft ||
            (mode === "write" && !!text.trim() && text !== bodyOf(base))
          }
          onClick={() => {
            view("original");
            showHistory(!history);
            edit(null);
          }}
        >
          历史版本
        </button>
        <button
          disabled={
            busy ||
            hasDraft ||
            (mode === "write" && !!text.trim() && text !== bodyOf(base))
          }
          onClick={() => {
            view("summary");
            showHistory(false);
            edit(base.summary);
          }}
        >
          编辑整理稿
        </button>
        <button
          className="danger"
          disabled={
            busy ||
            hasDraft ||
            (mode === "write" && !!text.trim() && text !== bodyOf(base))
          }
          onClick={() => {
            if (confirm("将当天日记移至最近删除？30 天内可以恢复。"))
              void discard(base)
                .then(() => {
                  current.current = undefined;
                  setBase(undefined);
                  setText("");
                  view("write");
                  edit(null);
                  showHistory(false);
                  msg("已移至最近删除");
                  if (fromCalendar) void navigate(back, { replace: true });
                })
                .catch(() =>
                  (mode === "write" ? msg : tell)("删除失败，请刷新重试。"),
                );
          }}
        >
          删除日记
        </button>
      </div>
    </details>
  );
  if (mode === "write" || !base)
    return (
      <div ref={root} className="journal">
        <div className="between">
          <label className="picker">
            {dateName(day)} {weekday(day).replace("星期", "周")}{" "}
            <small>▼</small>
            <input
              type="date"
              aria-label="日记日期"
              value={day}
              onChange={(e) => {
                if (/^\d{4}-\d\d-\d\d$/.test(e.target.value)) {
                  pending.current?.();
                  select(e.target.value);
                }
              }}
            />
          </label>
          <div className="journalActions">
            <button
              className="soft"
              disabled={busy}
              onClick={() => void open()}
            >
              AI 总结
            </button>
            {menu}
          </div>
        </div>
        <p role="status">
          {day !== today && (
            <button className="backToday" onClick={() => select(today)}>
              {day.slice(0, 4)} · 回今天
            </button>
          )}
          {info} · {Array.from(text).length} 字
        </p>
        <textarea
          aria-label="日记原文"
          ref={input}
          value={text}
          placeholder="写点什么都可以，一句话也算。"
          onChange={(e) => change(e.target.value)}
        />
      </div>
    );
  return (
    <div className="journal sheet" ref={root}>
      <div className="between">
        <button
          className="plain"
          onClick={() => {
            ctrl.current?.abort();
            if (fromCalendar) {
              void navigate(back, { replace: true });
              return;
            }
            view("write");
            showHistory(false);
            edit(null);
          }}
        >
          ‹ 返回
        </button>
        {menu}
      </div>
      <div className="segments">
        {(["original", "summary"] as const).map((m, i) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => {
              view(m);
              showHistory(false);
            }}
          >
            {i ? "整理稿" : "原文"}
          </button>
        ))}
      </div>
      <h2 className="dateTitle">
        {dateName(day)} {weekday(day)}
      </h2>
      {hasDraft && (
        <Link className="btn soft" to={"/today?day=" + day}>
          有未保存草稿，先查看原文
        </Link>
      )}
      {status && <p role="status">{status}</p>}
      {history ? (
        <DiaryActions mobile page={base} disabled={busy} commit={commit} />
      ) : mode === "original" ? (
        <div className="prose">{bodyOf(base)}</div>
      ) : (
        <>
          {base.summary && (
            <p>
              {base.stale
                ? "原文已修改 · 整理稿可更新"
                : "AI 整理于 " +
                  new Date(base.updated).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }) +
                  " · 原文保持不变"}
            </p>
          )}
          {editing !== null ? (
            <>
              <textarea
                aria-label="AI 总结"
                value={editing}
                onChange={(e) => edit(e.target.value)}
              />
              <button
                disabled={busy || !editing.trim()}
                onClick={() =>
                  void commit({ ...base, summary: editing, stale: false })
                }
              >
                保存整理稿
              </button>
            </>
          ) : (
            <>
              {!base.summary && !busy && <p>尚未生成整理稿，原文已保存。</p>}
              <Reading daily text={base.summary} />
              <div className="sheetActions">
                {busy ? (
                  <button onClick={() => ctrl.current?.abort()}>
                    取消生成
                  </button>
                ) : config.model ? (
                  <button
                    className="soft"
                    disabled={hasDraft}
                    onClick={() => void generate(base)}
                  >
                    {base.summary ? "重新生成" : "生成整理稿"}
                  </button>
                ) : (
                  <Link className="btn soft" to="/settings">
                    连接 AI 模型
                  </Link>
                )}
                {base.summary && (
                  <button
                    className="soft"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(base.summary)
                        .then(() => tell("已复制"))
                        .catch(() => tell("复制失败，请手动复制"))
                    }
                  >
                    复制
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
