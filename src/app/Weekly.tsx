import { registerEditor } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { z } from "zod";
import { db, bodyOf, type Page, type Weekly as Note } from "../infra/db/local";
import { range, shiftDay, weekNumber } from "../domain/dates";
import { usable } from "../features/review/reviews";
import { endpoint, request, weekPrompt, failure } from "../infra/ai/local";
import { dateName, weekday } from "./DayHeader";
import { config } from "./Model";
import { Rhythm, levelOf } from "./Rhythm";
import {
  Figures,
  Next,
  chars,
  measure,
  streakRow,
  wordFigure,
  unrecorded,
} from "./Figures";
import { JournalPreview, Reading, Themes } from "./Reading";
import { EntryMenu } from "./EntryMenu";
import { CopyMarkdown, ReviewCard } from "./ReviewDraft";
import { NotePrompt } from "./NotePrompt";
import { t } from "./language";

export function Weekly({ today }: { today: string }) {
  const [params, setParams] = useSearchParams();
  const day = z.iso.date().safeParse(params.get("week")).data ?? today;
  const { from: start, to: end } = range(day, "week");
  const mode = params.get("mode");
  function go(next: string, mode?: string) {
    setParams({ tab: "week", week: next, ...(mode ? { mode } : {}) });
  }
  const data = useLiveQuery(
    () =>
      db.transaction("r", db.pages, db.weeks, async () => ({
        start,
        pages: (
          await db.pages.where("day").between(start, end, true, true).toArray()
        ).filter((p) => p.entries.length),
        note: await db.weeks.get(start),
      })),
    [start, end],
  );
  if (data?.start !== start)
    return <p>{t("正在读取周记…", "Loading weekly journal…")}</p>;
  return (
    <Week key={start} {...data} end={end} today={today} mode={mode} go={go} />
  );
}

function Week({
  start,
  end,
  pages,
  note,
  today,
  mode,
  go,
}: {
  start: string;
  end: string;
  today: string;
  pages: Page[];
  note?: Note;
  mode: string | null;
  go: (day: string, mode?: string) => void;
}) {
  const [value, setValue] = useState(note?.text ?? "");
  const [status, setStatus] = useState("");
  const [listing, list] = useState(false);
  const [openDay, showDay] = useState<string | null>(null);
  const selectedEntry = pages.find((p) => p.day === openDay) ?? pages.at(-1);
  const [busy, lock] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const pressingTool = useRef(false);
  const [preview, showPreview] = useState(!!note?.text);
  function returnToWriting() {
    list(false);
    editor.current?.focus({ preventScroll: true });
    requestAnimationFrame(() =>
      editor.current?.scrollIntoView({ block: "nearest" }),
    );
  }
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.closest("main")?.scrollTo(0, 0);
  }, [start]);
  const base = useRef(note);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef(Promise.resolve(true));
  const draft = useRef(value);
  const ctrl = useRef<AbortController | null>(null);
  function flush() {
    clearTimeout(pending.current);
    pending.current = undefined;
    const text = draft.current;
    queue.current = queue.current
      .then(async () => {
        if (text === (base.current?.text ?? "")) return true;
        const next = { start, text, updated: new Date().toISOString() };
        await db.transaction("rw", db.weeks, async () => {
          const current = await db.weeks.get(start);
          if (JSON.stringify(current) !== JSON.stringify(base.current))
            throw Error("conflict");
          if (text.trim()) await db.weeks.put(next);
          else await db.weeks.delete(start);
        });
        base.current = text.trim() ? next : undefined;
        if (draft.current === text) setStatus(t("已自动保存", "Saved"));
        return true;
      })
      .catch(() => {
        setStatus(
          t(
            "保存失败，请复制内容后重新打开。",
            "Save failed. Copy your text before reopening.",
          ),
        );
        return false;
      });
    return queue.current;
  }
  useEffect(() => {
    const savePending = () => {
      if (pending.current) void flush();
    };
    const unregister = registerEditor(async () => {
      savePending();
      await queue.current;
    });
    window.addEventListener("pagehide", savePending);
    document.addEventListener("visibilitychange", savePending);
    return () => {
      unregister();
      savePending();
      ctrl.current?.abort();
      window.removeEventListener("pagehide", savePending);
      document.removeEventListener("visibilitychange", savePending);
    };
  }, []); // The editor is keyed by its week.
  function change(text: string) {
    if (ctrl.current) return;
    draft.current = text;
    setValue(text);
    setStatus(t("正在保存…", "Saving…"));
    clearTimeout(pending.current);
    pending.current = setTimeout(() => void flush(), 500);
  }
  const dates =
    dateName(start) +
    " – " +
    (start.slice(0, 7) === end.slice(0, 7)
      ? t(Number(end.slice(8)) + "日", end.slice(8))
      : dateName(end));
  const number = weekNumber(start);
  const title = t(`第${number}周周记`, `Week ${number} journal`);
  const sources = pages.filter(usable);
  async function generate() {
    if (ctrl.current) return;
    if (!sources.length) {
      setStatus(
        t(
          "请先生成本周日记的 AI 整理稿。",
          "Create daily AI drafts for this week first.",
        ),
      );
      return;
    }
    const skip =
      pages.length > sources.length
        ? t(
            "缺失或过期的整理稿会跳过。",
            " Missing or outdated drafts are skipped.",
          )
        : "";
    const replacement = draft.current.trim()
      ? t(
          "生成后将替换现有周记。",
          "The result will replace the existing journal. ",
        )
      : t("生成后将自动保存周记。", "The result will be saved automatically. ");
    if (
      !confirm(
        t(
          `将向 ${endpoint(config.base)} 发送 ${sources.length} 天的 AI 整理稿。${skip}${replacement}继续吗？`,
          `Send ${sources.length} daily AI drafts to ${endpoint(config.base)}? ${skip}${replacement}Continue?`,
        ),
      )
    )
      return;
    const c = new AbortController();
    ctrl.current = c;
    const timeout = setTimeout(() => c.abort("timeout"), 90000);
    lock(true);
    try {
      if (!(await flush())) return;
      c.signal.throwIfAborted();
      setStatus(t("正在起稿…", "Drafting…"));
      const previous = base.current;
      const text = await request(
        {
          ...config,
          prompt: (config.weekPrompt || weekPrompt).replace(
            "{起止日期}",
            start + " – " + end,
          ),
        },
        c.signal,
        {
          day: start + " – " + end,
          source: "每日 AI 整理稿",
          entries: sources.map((p) => p.day + "\n" + p.summary),
        },
      );
      const next = { start, text, updated: new Date().toISOString() };
      await db.transaction("rw", db.weeks, async () => {
        const current = await db.weeks.get(start);
        c.signal.throwIfAborted();
        if (JSON.stringify(current) !== JSON.stringify(previous))
          throw Error(
            t(
              "周记已在其他页面修改，请重新打开。",
              "The journal changed elsewhere. Reopen it.",
            ),
          );
        await db.weeks.put(next);
        c.signal.throwIfAborted();
      });
      base.current = next;
      draft.current = text;
      setValue(text);
      showPreview(true);
      setStatus(t("周记已保存", "Weekly journal saved"));
    } catch (error) {
      setStatus(failure(error, c.signal));
    } finally {
      clearTimeout(timeout);
      ctrl.current = null;
      lock(false);
    }
  }
  async function removeNote() {
    clearTimeout(pending.current);
    pending.current = undefined;
    if (!base.current && !draft.current.trim()) return;
    if (
      !confirm(
        t(
          "删除周记后无法恢复，确定删除？",
          "Deleting this weekly journal cannot be undone. Continue?",
        ),
      )
    )
      return;
    ctrl.current?.abort();
    if (!(await flush())) return;
    try {
      await db.weeks.delete(start);
    } catch {
      setStatus(t("删除失败，请重试。", "Could not delete it. Try again."));
      return;
    }
    base.current = undefined;
    draft.current = "";
    setValue("");
    setStatus(t("周记已删除", "Weekly journal deleted"));
    go(start);
  }
  const ai = config.model ? (
    <button
      className="soft"
      onClick={() => (busy ? ctrl.current?.abort() : void generate())}
    >
      <ActionIcon kind={busy ? "cancel" : "ai"} />
      {busy
        ? t("取消起稿", "Cancel drafting")
        : value.trim()
          ? t("重新生成", "Regenerate")
          : t("AI 起稿", "Draft with AI")}
    </button>
  ) : (
    <Link className="btn soft" to="/settings?panel=model">
      <ActionIcon kind="connect" />
      {t("连接 AI 模型", "Connect AI model")}
    </Link>
  );

  if (mode)
    return (
      <div className="journal sheet fullEditor journalEditor reviewDraft">
        <div className="between">
          <button
            className="plain"
            onClick={async () => {
              ctrl.current?.abort();
              if (await flush()) {
                list(false);
                go(start);
              }
            }}
          >
            {t("‹ 回顾", "‹ Review")}
          </button>
          <div
            className="journalActions"
            onPointerDown={() => {
              pressingTool.current = true;
            }}
            onPointerUp={() => {
              pressingTool.current = false;
            }}
            onPointerCancel={() => {
              pressingTool.current = false;
            }}
          >
            <button
              className="soft"
              aria-expanded={listing}
              onClick={() => (listing ? returnToWriting() : list(true))}
            >
              <ActionIcon kind="book" />
              {t("本周日记", "This week")}
            </button>
            <EntryMenu>
              <button className="danger" onClick={() => void removeNote()}>
                <ActionIcon kind="trash" />
                {t("删除", "Delete")}
              </button>
            </EntryMenu>
          </div>
        </div>
        <div className="reviewDraftScroll">
          <h2 className="dateTitle">{title}</h2>
          <p role="status">
            {dates} · {status || t("自动保存", "Autosaves")}
          </p>
          {listing && (
            <div
              className="weekDays"
              onKeyDown={(event) => {
                if (event.key === "Escape") returnToWriting();
              }}
            >
              {selectedEntry ? (
                <>
                  <div
                    className="weekPicker"
                    role="group"
                    aria-label={t("选择日记日期", "Choose a diary date")}
                  >
                    {Array.from({ length: 7 }, (_, i) => {
                      const day = shiftDay(start, i);
                      const available = pages.some((p) => p.day === day);
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-label={dateName(day) + " " + weekday(day)}
                          disabled={!available}
                          aria-pressed={selectedEntry.day === day}
                          onClick={() => showDay(day)}
                        >
                          <span>{t("一二三四五六日"[i]!, "MTWTFSS"[i]!)}</span>
                          {Number(day.slice(-2))}
                        </button>
                      );
                    })}
                  </div>
                  <div className="weekReferenceHeading">
                    <h3 id="weekReferenceDate" aria-live="polite">
                      {dateName(selectedEntry.day)} {weekday(selectedEntry.day)}
                    </h3>
                    <button className="plain" onClick={returnToWriting}>
                      <ActionIcon kind="back" />
                      {t("返回周记", "Back to journal")}
                    </button>
                  </div>
                  <section
                    key={selectedEntry.day}
                    className="weekDayView"
                    tabIndex={0}
                    aria-labelledby="weekReferenceDate"
                  >
                    <p className="original">{bodyOf(selectedEntry)}</p>
                    {selectedEntry.summary.trim() && (
                      <>
                        <h3>{t("AI 整理稿", "AI draft")}</h3>
                        <Reading text={selectedEntry.summary} daily />
                      </>
                    )}
                  </section>
                </>
              ) : (
                <p>{t("本周暂无日记。", "No diary entries this week.")}</p>
              )}
            </div>
          )}
          <div className="periodText">
            {preview && value.trim() ? (
              <JournalPreview
                className="weeklyBody"
                text={value}
                label={t("周记正文", "Weekly journal text")}
                disabled={busy}
                onEdit={() => showPreview(false)}
              />
            ) : (
              <textarea
                autoFocus={!busy}
                ref={editor}
                onBlur={(event) => {
                  const saved = pending.current ? flush() : queue.current;
                  if (
                    pressingTool.current ||
                    listing ||
                    busy ||
                    event.relatedTarget?.closest(
                      ".journalActions, .weekDays",
                    ) ||
                    !value.trim()
                  )
                    return;
                  void saved.then((ok) => {
                    if (
                      ok &&
                      value === draft.current &&
                      document.activeElement !== editor.current
                    )
                      showPreview(true);
                  });
                }}
                aria-label={t("周记正文", "Weekly journal text")}
                value={value}
                readOnly={busy}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(event) => {
                  if (
                    !event.nativeEvent.isComposing &&
                    (event.metaKey || event.ctrlKey) &&
                    event.key === "Enter"
                  )
                    event.currentTarget.blur();
                }}
                placeholder={t(
                  "写下这一周想记住的事。",
                  "What would you like to remember from this week?",
                )}
              />
            )}
          </div>
        </div>
        <div className="reviewDraftActions">
          {ai}
          <CopyMarkdown text={value} onStatus={setStatus} />
        </div>
      </div>
    );
  const recorded = new Set(pages.map((p) => p.day));
  const m = measure(pages);
  const maxChars = Math.max(0, ...pages.map(chars));
  const cells = Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(start, i);
    const page = pages.find((p) => p.day === day);
    return {
      key: day,
      label: String(Number(day.slice(-2))),
      title: day,
      name: dateName(day),
      level: levelOf(page ? chars(page) : 0, maxChars),
      to: "/today?day=" + day,
    };
  });
  const figures = [
    {
      key: "days",
      value: pages.length + t(" 天", " days"),
      label: t("记录", "Recorded"),
      rows: unrecorded(start, end < today ? end : today, recorded).map(
        (day) => ({
          key: day,
          text: dateName(day),
          hint: t("补写 ›", "Write ›"),
          to: "/today?day=" + day,
        }),
      ),
    },
    wordFigure(m),
    {
      key: "streak",
      value: m.longest + t(" 天", " days"),
      label: t("最长连续", "Longest run"),
      rows: [streakRow(m)],
    },
  ];
  const toTidy = pages.filter((p) => !usable(p));
  const ready = t(
    "本周 " +
      pages.length +
      " 天有记录 · " +
      sources.length +
      " 天有可用整理稿",
    pages.length +
      " days recorded · " +
      sources.length +
      " with a usable AI draft",
  );
  return (
    <div className="weeklyReview" ref={root}>
      <div className="between period">
        <button
          aria-label={t("上一周", "Previous week")}
          onClick={() => go(shiftDay(start, -7))}
        >
          ‹
        </button>
        <strong>
          {dates} · {t(`第${number}周`, `Week ${number}`)}
        </strong>
        <button
          aria-label={t("下一周", "Next week")}
          onClick={() => go(shiftDay(start, 7))}
        >
          ›
        </button>
      </div>
      <Figures key={start} items={figures} />
      <Rhythm
        caption={t(
          "节奏 · 深浅 = 当天字数，点格子进入当天",
          "Rhythm · shade shows characters that day; tap a cell to open it",
        )}
        cells={cells}
      />
      {note?.text ? (
        <ReviewCard
          title={title}
          editLabel={t("编辑", "Edit")}
          text={note.text}
          meta={
            t("更新于 ", "Updated ") +
            new Date(note.updated).toLocaleDateString(t("zh-CN", "en"))
          }
          onEdit={() => {
            showPreview(true);
            go(start, "write");
          }}
        />
      ) : (
        <NotePrompt
          title={t("我的周记", "My weekly journal")}
          writeLabel={t("写周记", "Write journal")}
          onWrite={() => go(start, "write")}
          ready={ready}
          empty={t("本周还没写。", "No journal for this week yet.")}
        >
          {config.model ? (
            <button
              className="soft"
              onClick={() => {
                go(start, "write");
                void generate();
              }}
            >
              <ActionIcon kind="ai" />
              {t("用 AI 起稿", "Draft with AI")}
            </button>
          ) : null}
        </NotePrompt>
      )}
      <Themes days={pages} limit={6} />
      <Next
        collapsed
        title={t(
          "下一步 · " + toTidy.length + " 天待整理",
          "Next · " + toTidy.length + " days to tidy",
        )}
        rows={toTidy.map((p) => ({
          key: p.day,
          text: p.day,
          hint:
            (p.summary.trim() ? t("更新", "Update") : t("生成", "Create")) +
            t(" 整理稿 ›", " draft ›"),
          to: "/today?day=" + p.day + "&summary=1",
        }))}
      />
    </div>
  );
}
