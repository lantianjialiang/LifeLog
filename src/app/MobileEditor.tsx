import { EntryMenu } from "./EntryMenu";
import { registerEditor } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  blank,
  bodyOf,
  discard,
  draft,
  save,
  withBody,
  type Content,
  type Page,
  type Draft,
} from "../infra/db/local";
import { Summary } from "./Summary";
import { config } from "./Model";
import { dateName, weekday, nextWeek, WeekDates } from "./DayHeader";
import { shiftDay } from "../domain/dates";
import { useGrowingTextarea } from "./useGrowingTextarea";
import "./today.css";

export type EditorSnapshot = {
  day: string;
  page?: Page;
  saved?: Draft;
  unsaved?: string;
};
export type ResizePreparation = {
  current: (() => Promise<EditorSnapshot>) | null;
};

export const draftSaved = () =>
  t("草稿已保存 · 尚未写入日记", "Draft saved · Not yet in your diary");

export const entrySaved = () => t("日记已保存", "Diary entry saved");
export const unsavedEntry = () =>
  t(
    "当前原文尚未保存，请复制内容。",
    "This entry is still unsaved. Copy your text.",
  );

export function MobileEditor({
  day,
  today,
  page,
  saved,
  unsaved,
  select,
  fromCalendar,
  focus,
  prepareResize,
}: {
  day: string;
  today: string;
  page?: Page;
  saved?: Draft;
  unsaved?: string;
  select: (day: string) => void;
  fromCalendar: boolean;
  focus?: boolean;
  prepareResize: ResizePreparation;
}) {
  const navigate = useNavigate();
  const back = "/calendar?day=" + day;
  const [base, setBase] = useState(page);
  const current = useRef(page);
  const currentDraft = useRef(saved);
  const [text, setText] = useState(
    unsaved ?? saved?.text ?? bodyOf(page ?? blank(day)),
  );
  const [info, msg] = useState(
    unsaved !== undefined
      ? unsavedEntry()
      : saved
        ? draftSaved()
        : page
          ? entrySaved()
          : t("停笔后自动保存日记", "Diary entry saves automatically"),
  );
  const [mode, view] = useState<"write" | "original" | "summary">(
    fromCalendar ? "summary" : "write",
  );
  const [error, showError] = useState("");
  const [busy, lock] = useState(false);
  const [settling, setSettling] = useState(false);
  const [needsCommit, setNeedsCommit] = useState(
    !!saved || unsaved !== undefined,
  );
  const mounted = useRef(false);
  const queue = useRef(Promise.resolve());
  const persisted = useRef(saved?.text ?? bodyOf(page ?? blank(day)));
  const pending = useRef<((preserve?: boolean) => void) | null>(null);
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
      unregister();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
  async function write(next: Content) {
    const updated = await save(
      next,
      current.current?.version ?? 0,
      currentDraft.current?.token,
    );
    currentDraft.current = undefined;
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
          : t("停笔后自动保存日记", "Diary entry saves automatically"),
      );
      return;
    }
    if (new TextEncoder().encode(value).length > 409600) {
      msg(t("超过 400 KiB，未保存", "Over 400 KiB, not saved"));
      return;
    }
    msg(t("正在保存…", "Saving…"));
    const flush = (preserve = false) => {
      if (pending.current !== flush) return;
      pending.current = null;
      queue.current = queue.current
        .then(async () => {
          const data = current.current ?? blank(day);
          if (preserve || needsCommit || currentDraft.current) {
            const draftId = crypto.randomUUID();
            const next = {
              day,
              base: current.current?.version ?? 0,
              text: value,
              token: draftId,
            };
            await draft(next, currentDraft.current?.token);
            currentDraft.current = next;
            setNeedsCommit(true);
          } else if (value !== bodyOf(data)) {
            await write(withBody(data, value));
          }
          persisted.current = value;
          if (!pending.current)
            msg(currentDraft.current ? draftSaved() : entrySaved());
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
  useLayoutEffect(() => {
    prepareResize.current = async () => {
      setSettling(true);
      pending.current?.(true);
      await queue.current;
      const unsaved =
        mode === "write" && persisted.current !== text ? text : undefined;
      setSettling(false);
      return {
        day,
        page: current.current,
        saved: currentDraft.current,
        unsaved,
      };
    };
    return () => {
      prepareResize.current = null;
    };
  }, [day, mode, prepareResize, text]);

  async function saveDraft() {
    if (
      settling ||
      !text.trim() ||
      new TextEncoder().encode(text).length > 409600
    )
      return;
    setSettling(true);
    pending.current = null;
    const writeDraft = queue.current.then(async () => {
      await write(withBody(current.current ?? blank(day), text));
      persisted.current = text;
      setNeedsCommit(false);
      msg(entrySaved());
    });
    queue.current = writeDraft.catch(() => {
      msg(
        t(
          "保存失败，请复制原文并检查空间或其他标签页。",
          "Save failed. Copy your entry and check storage or other tabs.",
        ),
      );
    });
    await queue.current;
    setSettling(false);
  }
  async function open() {
    if (settling || busy || needsCommit) return;
    setSettling(true);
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
    showError("");
  }
  async function saveSummary(next: Content) {
    const writeSummary = queue.current.then(() => write(next));
    queue.current = writeSummary.catch(() => {});
    await writeSummary;
  }
  function chooseDay(value: string) {
    if (value > today || settling || value === day) return;
    pending.current?.();
    select(value);
  }
  const hasDraft = fromCalendar && !!saved;
  const plain = document.documentElement.dataset.style === "plain";
  const copySummary = useRef<(() => void) | null>(null);
  const setCopy = useCallback((fn: (() => void) | null) => {
    copySummary.current = fn;
  }, []);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const summaryActions = useRef<{
    generate: () => void;
    cancel: () => void;
  } | null>(null);
  const setGenerate = useCallback(
    (actions: { generate: () => void; cancel: () => void } | null) => {
      summaryActions.current = actions;
    },
    [],
  );
  const menu = base && (
    <EntryMenu>
      <button disabled={!base.summary} onClick={() => copySummary.current?.()}>
        <ActionIcon kind="copy" />
        {t("复制", "Copy")}
      </button>
      <button
        className="danger"
        disabled={busy || settling || hasDraft}
        onClick={() => void remove()}
      >
        <ActionIcon kind="trash" />
        {t("删除", "Delete")}
      </button>
    </EntryMenu>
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
        currentDraft.current ||
        (mode === "write" && text.trim() && text !== bodyOf(latest))
      ) {
        (mode === "write" ? msg : showError)(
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
      persisted.current = "";
      msg(t("已移至最近删除", "Moved to Recently Deleted"));
      if (fromCalendar) void navigate(back, { replace: true });
    } catch {
      (mode === "write" ? msg : showError)(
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
                className="plain mobileSummary"
                disabled={busy || settling || needsCommit || !text.trim()}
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
        {needsCommit && (
          <button
            className="primary actionFill"
            disabled={settling || !text.trim()}
            onClick={() => void saveDraft()}
          >
            <ActionIcon kind="save" />
            {base ? t("保存修改", "Save changes") : t("保存日记", "Save entry")}
          </button>
        )}
      </div>
    );
  return (
    <div
      className={
        "journal sheet dailyDraftPage" + (plain ? " dailyDraftPlain" : "")
      }
      ref={root}
    >
      <div className="between">
        <button
          className="plain"
          disabled={settling || busy}
          onClick={() => {
            if (fromCalendar) {
              void navigate(back, { replace: true });
              return;
            }
            view("write");
          }}
        >
          {plain && <ActionIcon kind="back" />}
          {plain ? t("返回", "Back") : t(" ‹ 返回 ", " ‹ Back ")}
        </button>
        <div className="journalActions">
          {config.model ? (
            <button
              className="plain topAction"
              disabled={
                hasDraft || settling || (!summaryBusy && !base.entries.length)
              }
              onClick={() =>
                summaryActions.current?.[summaryBusy ? "cancel" : "generate"]()
              }
            >
              {summaryBusy
                ? t("取消生成", "Cancel generation")
                : base.summary
                  ? t("重新生成", "Regenerate")
                  : t("生成总结", "Generate summary")}
            </button>
          ) : (
            <Link className="plain topAction" to="/settings?panel=model">
              {t("连接 AI 模型", "Connect AI model")}
            </Link>
          )}
          {menu}
        </div>
      </div>
      <div className="segments">
        {(["original", "summary"] as const).map((m, i) => (
          <button
            key={m}
            disabled={settling || busy}
            aria-pressed={mode === m}
            onClick={async () => {
              pending.current?.();
              await queue.current;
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
      {error && <p role="alert">{error}</p>}
      {mode === "original" &&
        (hasDraft ? (
          <Link className="prose originalEdit" to={"/today?day=" + day}>
            {bodyOf(base)}
          </Link>
        ) : (
          <div className="dailyDraftBody originalBody">
            <div className="dailyDraftStatus">
              <span role="status">{info}</span>
              <span className="dailyDraftCount">
                {Array.from(text).length}
                {t(" 字", " chars")}
              </span>
            </div>
            <textarea
              className="dailyDraftText"
              aria-label={t("日记原文", "Diary entry")}
              value={text}
              readOnly={settling}
              placeholder={t(
                "写点什么都可以，一句话也算。",
                "Write anything, even a single sentence.",
              )}
              onChange={(e) => change(e.target.value)}
            />
            {needsCommit && (
              <button
                className="primary actionFill"
                disabled={settling || !text.trim()}
                onClick={() => void saveDraft()}
              >
                <ActionIcon kind="save" />
                {base
                  ? t("保存修改", "Save changes")
                  : t("保存日记", "Save entry")}
              </button>
            )}
          </div>
        ))}
      <div className="dailyDraftPanel" hidden={mode !== "summary"}>
        <Summary
          data={base}
          disabled={hasDraft || settling}
          commit={saveSummary}
          onSaving={lock}
          registerCopy={setCopy}
          registerGenerate={setGenerate}
          onBusy={setSummaryBusy}
          sheet
        />
      </div>
    </div>
  );
}
