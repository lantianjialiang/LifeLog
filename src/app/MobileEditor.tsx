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
import { dateName, weekday, WeekDates } from "./DayHeader";
import { shiftDay } from "../domain/dates";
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
  const ctrl = useRef<AbortController | null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef<(() => void) | null>(null);
  const input = useGrowingTextarea(text);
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
    if (saved && token.current && !pending.current) change(text);
    pending.current?.();
    await queue.current;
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
    pending.current?.();
    await queue.current;
    if (editing === null || editing === (current.current?.summary ?? ""))
      edit(null);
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
    pending.current?.();
    select(value);
  }
  const hasDraft = fromCalendar && !!saved;
  const menu = base && (
    <details className="more">
      <summary aria-label={t("更多", "More")}>⋯</summary>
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
            view("summary");
            tell("");
            edit(base.summary);
          }}
        >
          {t(" 编辑整理稿 ", " Edit AI draft ")}
        </button>
        <button
          className="danger"
          disabled={
            busy ||
            hasDraft ||
            (mode === "write" && !!text.trim() && text !== bodyOf(base))
          }
          onClick={() => {
            if (
              confirm(
                t(
                  "将当天日记移至最近删除？30 天内可以恢复。",
                  "Move this day's entry to Recently Deleted? You can restore it within 30 days.",
                ),
              )
            )
              void discard(base)
                .then(() => {
                  current.current = undefined;
                  setBase(undefined);
                  setText("");
                  view("write");
                  edit(null);
                  msg(t("已移至最近删除", "Moved to Recently Deleted"));
                  if (fromCalendar) void navigate(back, { replace: true });
                })
                .catch(() =>
                  (mode === "write" ? msg : tell)(
                    t(
                      "删除失败，请刷新重试。",
                      "Delete failed. Refresh and try again.",
                    ),
                  ),
                );
          }}
        >
          {t(" 删除日记 ", " Delete entry ")}
        </button>
      </div>
    </details>
  );
  if (mode === "write" || !base)
    return (
      <div ref={root} className="journal">
        <div className="between">
          <h2 className="dateTitle">{dateName(day)}</h2>
          <div className="journalActions">
            <button
              className="soft"
              disabled={busy}
              onClick={() => void open()}
            >
              {t(" AI 总结 ", " AI summary ")}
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
            onClick={() => chooseDay(shiftDay(day, 7))}
          >
            ›
          </button>
        </div>
        <p role="status">
          {day !== today && (
            <button className="backToday" onClick={() => select(today)}>
              {day.slice(0, 4)}
              {t(" · 回今天 ", " · Today ")}
            </button>
          )}
          {info} · {Array.from(text).length}
          {t(" 字 ", " characters ")}
        </p>
        <textarea
          aria-label={t("日记原文", "Diary entry")}
          ref={input}
          value={text}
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
      <div className="journal sheet fullEditor">
        <div className="between">
          <h2>{t(" 编辑整理稿 ", " Edit AI draft ")}</h2>
          <button className="primary" onClick={() => void finishEditing()}>
            {t(" 完成 ", " Done ")}
          </button>
        </div>
        <p role="status">
          {status || t("修改自动保存", "Changes save automatically")}
        </p>
        <textarea
          aria-label={t("AI 总结", "AI summary")}
          value={editing}
          onChange={(e) => changeSummary(e.target.value)}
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
                {t(" 取消生成 ", " Cancel generation ")}
              </button>
            ) : config.model ? (
              <button
                className="soft"
                disabled={hasDraft}
                onClick={() => void generate(base)}
              >
                {base.summary
                  ? t("重新生成", "Regenerate")
                  : t("生成整理稿", "Generate AI draft")}
              </button>
            ) : (
              <Link className="btn soft" to="/settings">
                {t(" 连接 AI 模型 ", " Connect AI model ")}
              </Link>
            )}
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
                {t(" 复制 ", " Copy ")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
