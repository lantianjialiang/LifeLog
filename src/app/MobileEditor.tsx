import { registerEditor } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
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
import { dateName, weekday, nextWeek, WeekDates } from "./DayHeader";
import { shiftDay } from "../domain/dates";
import { Reading } from "./Reading";
import { useGrowingTextarea } from "./useGrowingTextarea";
import "./today.css";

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
    saved
      ? t("已恢复草稿", "Draft restored")
      : page
        ? t("已自动保存", "Saved")
        : t("内容会自动保存", "Autosaves"),
  );
  const [mode, view] = useState<"write" | "original" | "summary">(
    fromCalendar ? "summary" : "write",
  );
  const [editing, edit] = useState<string | null>(null);
  const [status, tell] = useState("");
  const [busy, lock] = useState(false);
  const [settling, setSettling] = useState(false);
  const mounted = useRef(false);
  const ctrl = useRef<AbortController | null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef<(() => void) | null>(null);
  const input = useGrowingTextarea(mode === "write" ? text : "");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.closest("main")?.scrollTo(0, 0);
  }, [mode]);
  useEffect(() => {
    if (focus) {
      input.current?.focus();
      input.current?.setSelectionRange(text.length, text.length);
    }
  }, [focus, input]);
  useEffect(() => {
    mounted.current = true;
    const flush = () => pending.current?.();
    const unregister = registerEditor(() => {
      flush();
      return queue.current;
    });
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      mounted.current = false;
      flush();
      ctrl.current?.abort();
      unregister();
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
          ? t(
              "原文未删除，请从右上角更多菜单删除",
              "Entry not deleted. Use the ⋯ menu to delete it.",
            )
          : t("内容会自动保存", "Autosaves"),
      );
      return;
    }
    if (new TextEncoder().encode(value).length > 409600) {
      msg(t("超过 400 KiB，未保存", "Over 400 KiB, not saved"));
      return;
    }
    msg(t("正在保存…", "Saving…"));
    const flush = () => {
      if (pending.current !== flush) return;
      pending.current = null;
      queue.current = queue.current
        .then(async () => {
          const data = current.current ?? blank(day);
          if (token.current || value !== bodyOf(data))
            await write(withBody(data, value));
          if (!pending.current) msg(t("已自动保存", "Saved"));
        })
        .catch(() =>
          msg(
            t(
              "保存失败，请复制原文并检查空间或其他标签页。",
              "Save failed. Copy your entry and check storage or other tabs.",
            ),
          ),
        );
    };
    pending.current = flush;
    setTimeout(flush, 500);
  }
  async function open() {
    if (settling || busy) return;
    setSettling(true);
    if (saved && token.current && !pending.current) change(text);
    pending.current?.();
    await queue.current;
    if (!mounted.current) return;
    setSettling(false);
    if (text.trim() && text !== bodyOf(current.current ?? blank(day))) return;
    if (!current.current) {
      msg(t("先写一点日记，再整理", "Write an entry first"));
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
    tell(t("正在整理日记…", "Creating AI draft…"));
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
  async function finishEditing() {
    if (settling) return;
    setSettling(true);
    try {
      pending.current?.();
      await queue.current;
      if (mounted.current && editing === (current.current?.summary ?? ""))
        edit(null);
    } finally {
      if (mounted.current) setSettling(false);
    }
  }
  function changeSummary(value: string) {
    edit(value);
    tell(t("正在保存…", "Saving…"));
    const flush = () => {
      if (pending.current !== flush) return;
      pending.current = null;
      queue.current = queue.current
        .then(async () => {
          const data = current.current;
          if (data && value !== data.summary)
            await write({ ...data, summary: value, stale: false });
          if (!pending.current) tell(t("已自动保存", "Saved"));
        })
        .catch(() =>
          tell(
            t(
              "保存失败，请复制内容后重试。",
              "Save failed. Copy your text and try again.",
            ),
          ),
        );
    };
    pending.current = flush;
    setTimeout(flush, 500);
  }
  function chooseDay(value: string) {
    if (value > today || settling || value === day) return;
    pending.current?.();
    select(value);
  }
  const hasDraft = fromCalendar && !!saved;
  const menu = (base || mode === "write") && (
    <details className="more">
      <summary aria-label={t("更多", "More")}>
        <svg
          width="22"
          height="22"
          viewBox="0 0 22 22"
          fill="currentColor"
          aria-hidden="true"
        >
          {[3, 11, 19].map((x) => (
            <circle key={x} cx={x} cy="11" r="1.6" />
          ))}
        </svg>
      </summary>
      <div
        onClick={(e) =>
          e.currentTarget.closest("details")?.removeAttribute("open")
        }
      >
        {mode === "write" && (
          <button
            disabled={busy || settling}
            onClick={() => input.current?.focus({ preventScroll: true })}
          >
            <ActionIcon kind="edit" />
            {t("编辑原文", "Edit original")}
          </button>
        )}
        {base && (
          <button
            className="danger"
            disabled={busy || settling || hasDraft}
            onClick={() => void remove()}
          >
            <ActionIcon kind="trash" />
            {t("删除日记", "Delete entry")}
          </button>
        )}
      </div>
    </details>
  );
  async function remove() {
    if (!base || busy || settling || hasDraft) return;
    if (
      !confirm(
        t(
          "将当天日记移至最近删除？30 天内可以恢复。",
          "Move this day's entry to Recently Deleted? You can restore it within 30 days.",
        ),
      )
    )
      return;
    setSettling(true);
    try {
      pending.current?.();
      await queue.current;
      const latest = current.current;
      if (
        !latest ||
        token.current ||
        (mode === "write" && text.trim() && text !== bodyOf(latest)) ||
        (editing !== null && editing !== latest.summary)
      ) {
        (mode === "write" ? msg : tell)(
          t(
            "请先保存修改，再删除日记。",
            "Save your changes before deleting the entry.",
          ),
        );
        return;
      }
      await discard(latest);
      if (!mounted.current) return;
      current.current = undefined;
      setBase(undefined);
      setText("");
      view("write");
      edit(null);
      msg(t("已移至最近删除", "Moved to Recently Deleted"));
      if (fromCalendar) void navigate(back, { replace: true });
    } catch {
      (mode === "write" ? msg : tell)(
        t("删除失败，请刷新重试。", "Delete failed. Refresh and try again."),
      );
    } finally {
      setSettling(false);
    }
  }
  if (mode === "write" || !base)
    return (
      <div ref={root} className="journal mobileJournal">
        <div className="mobileJournalHeader">
          <div className="mobileJournalTop">
            <div className="mobileJournalHeading">
              <h1>
                <button
                  className="mobileJournalHome"
                  title={t("回到今天", "Back to today")}
                  disabled={settling}
                  onClick={() => {
                    if (day === today) return;
                    chooseDay(today);
                    void navigate("/today");
                  }}
                >
                  {t("今日", "Today")}
                </button>
              </h1>
              <label className="picker mobileJournalMonth">
                {t(
                  day.slice(0, 4) + "年" + Number(day.slice(5, 7)) + "月",
                  new Date(day).toLocaleDateString("en", {
                    month: "short",
                    year: "numeric",
                    timeZone: "UTC",
                  }),
                )}
                <input
                  aria-label={t("日记日期", "Diary date")}
                  type="date"
                  max={today}
                  value={day}
                  disabled={settling}
                  onChange={(e) => {
                    if (/^\d{4}-\d\d-\d\d$/.test(e.target.value))
                      chooseDay(e.target.value);
                  }}
                />
              </label>
            </div>
            <div className="journalActions">
              <button
                className="soft mobileSummary actionFill"
                disabled={busy || settling || !text.trim()}
                onClick={() => void open()}
              >
                <ActionIcon kind="ai" />
                {t("AI 总结", "AI summary")}
              </button>
              {menu}
            </div>
          </div>
          <div className="mobileWeek">
            <button
              className="plain"
              aria-label={t("上一周", "Previous week")}
              onClick={() => chooseDay(shiftDay(day, -7))}
            >
              ‹
            </button>
            <WeekDates day={day} today={today} set={chooseDay} />
            <button
              className="plain"
              aria-label={t("下一周", "Next week")}
              disabled={!nextWeek(day, today)}
              onClick={() => chooseDay(nextWeek(day, today) ?? day)}
            >
              ›
            </button>
          </div>
          <div className="statusBar">
            <span role="status">{info}</span>
            <span>
              {Array.from(text).length}
              {t(" 字", " characters")}
            </span>
            {base?.summary && base.stale && (
              <span className="staleHint">
                {t(
                  "原文已修改 · 整理稿可更新",
                  "Entry changed · Draft can be updated",
                )}
              </span>
            )}
          </div>
        </div>
        <textarea
          aria-label={t("日记原文", "Diary entry")}
          ref={input}
          value={text}
          readOnly={settling}
          placeholder={t(
            "写点什么都可以，一句话也算。",
            "Write anything, even a single sentence.",
          )}
          onChange={(e) => change(e.target.value)}
        />
      </div>
    );
  if (editing !== null)
    return (
      <div className="journal sheet fullEditor summaryEditor">
        <h2>{t(" 编辑整理稿 ", " Edit AI draft ")}</h2>
        <p role="status">
          {status || t("修改自动保存", "Changes save automatically")}
        </p>
        <textarea
          aria-label={t("AI 总结", "AI summary")}
          value={editing}
          readOnly={settling}
          onChange={(e) => changeSummary(e.target.value)}
        />
        <button
          className="primary actionFill summaryDone"
          disabled={settling}
          onClick={() => void finishEditing()}
        >
          <ActionIcon kind="save" />
          {t(" 完成 ", " Done ")}
        </button>
      </div>
    );
  return (
    <div className="journal sheet" ref={root}>
      <div className="between">
        <button
          className="plain"
          disabled={settling}
          onClick={() => {
            ctrl.current?.abort();
            if (fromCalendar) {
              void navigate(back, { replace: true });
              return;
            }
            view("write");
            edit(null);
          }}
        >
          {t(" ‹ 返回 ", " ‹ Back ")}
        </button>
        {menu}
      </div>
      <div className="segments">
        {(["original", "summary"] as const).map((m, i) => (
          <button
            key={m}
            disabled={settling}
            aria-pressed={mode === m}
            onClick={() => {
              view(m);
            }}
          >
            {i ? t("整理稿", "AI draft") : t("原文", "Original")}
          </button>
        ))}
      </div>
      <h2 className="dateTitle">
        {dateName(day)} {weekday(day)}
      </h2>
      {hasDraft && (
        <Link className="btn soft" to={"/today?day=" + day}>
          {t(
            " 有未保存草稿，先查看原文 ",
            " Review the unsaved diary draft first ",
          )}
        </Link>
      )}
      {status && <p role="status">{status}</p>}
      {mode === "original" ? (
        <div className="prose">{bodyOf(base)}</div>
      ) : (
        <>
          {base.summary && (
            <p>
              {base.stale
                ? t(
                    "原文已修改 · 整理稿可更新",
                    "Entry changed · Draft can be updated",
                  )
                : t("AI 整理于 ", "AI draft at ") +
                  new Date(base.updated).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }) +
                  t(" · 原文保持不变", " · Original preserved")}
            </p>
          )}
          {!base.summary && !busy && (
            <p>
              {t(
                " 尚未生成整理稿，原文已保存。 ",
                " No AI draft yet. Your entry is saved. ",
              )}
            </p>
          )}
          <Reading daily text={base.summary} />
          <div className="sheetActions">
            {busy ? (
              <button onClick={() => ctrl.current?.abort()}>
                <ActionIcon kind="cancel" />
                {t(" 取消生成 ", " Cancel generation ")}
              </button>
            ) : config.model ? (
              <button
                className="soft actionFill"
                disabled={hasDraft || settling}
                onClick={() => void generate(base)}
              >
                <ActionIcon kind="ai" />
                {base.summary
                  ? t("重新生成", "Regenerate")
                  : t("生成整理稿", "Generate AI draft")}
              </button>
            ) : (
              <Link className="btn soft" to="/settings?panel=model">
                <ActionIcon kind="connect" />
                {t(" 连接 AI 模型 ", " Connect AI model ")}
              </Link>
            )}
            <button
              className="soft"
              disabled={busy || hasDraft || settling}
              onClick={() => {
                view("summary");
                tell("");
                edit(base.summary);
              }}
            >
              <ActionIcon kind="edit" />
              {t(" 编辑 ", " Edit ")}
            </button>
            {base.summary && (
              <button
                className="soft"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(base.summary)
                    .then(() => tell(t("已复制", "Copied")))
                    .catch(() =>
                      tell(
                        t(
                          "复制失败，请手动复制",
                          "Copy failed. Select the text to copy it.",
                        ),
                      ),
                    )
                }
              >
                <ActionIcon kind="copy" />
                {t(" 复制 ", " Copy ")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
