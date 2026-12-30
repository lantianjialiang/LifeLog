import { registerEditor } from "./backupFlush";
import { openAtCaret } from "./editorCaret";
import { ActionIcon } from "./ActionIcon";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { z } from "zod";
import {
  db,
  bodyOf,
  save,
  snapshot,
  type Page,
  type Weekly as Note,
} from "../infra/db/local";
import { range, shiftDay, weekNumber } from "../domain/dates";
import { usable, weekSource } from "../features/review/reviews";
import { endpoint, weekPrompt, failure } from "../infra/ai/local";
import { createGeneration } from "./generation";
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
} from "./Figures";
import { JournalPreview, Reading, Themes } from "./Reading";
import { EntryMenu } from "./EntryMenu";
import {
  ChildSummaries,
  copyMarkdown,
  excerptOf,
  ReviewCard,
} from "./ReviewDraft";
import { NotePrompt } from "./NotePrompt";
import { t } from "./language";
import { Memories } from "./Memories";

const mobileViewport = matchMedia("(max-width: 880px)");

function subscribeViewport(onChange: () => void) {
  mobileViewport.addEventListener("change", onChange);
  return () => mobileViewport.removeEventListener("change", onChange);
}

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
    <Week key={start} {...data} today={today} end={end} mode={mode} go={go} />
  );
}

function Week({
  start,
  today,
  end,
  pages,
  note,
  mode,
  go,
}: {
  start: string;
  today: string;
  end: string;
  pages: Page[];
  note?: Note;
  mode: string | null;
  go: (day: string, mode?: string) => void;
}) {
  const [value, setValue] = useState(note?.text ?? "");
  const compact = useSyncExternalStore(
    subscribeViewport,
    () => mobileViewport.matches,
  );
  const [status, setStatus] = useState("");
  const [listing, list] = useState(false);
  const [openDay, showDay] = useState<string | null>(null);
  const selectedEntry = pages.find((p) => p.day === openDay) ?? pages.at(-1);
  const [busy, lock] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [batchStatus, setBatchStatus] = useState("");
  const batch = useRef<AbortController | null>(null);
  useEffect(() => () => batch.current?.abort(), []);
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
    if (deletingRef.current) return queue.current;
    clearTimeout(pending.current);
    pending.current = undefined;
    const text = draft.current;
    queue.current = queue.current
      .then(async () => {
        if (text === (base.current?.text ?? "")) return true;
        const next = {
          start,
          text,
          updated: new Date().toISOString(),
          source: weekSource(pages),
        };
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
    if (ctrl.current || deletingRef.current) return;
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
    if (ctrl.current || deletingRef.current) return;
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
    const model = config;
    const { generate: complete } = createGeneration(model, 90000);
    lock(true);
    try {
      if (!(await flush())) return;
      c.signal.throwIfAborted();
      setStatus(t("正在起稿…", "Drafting…"));
      const previous = base.current;
      const text = await complete(
        {
          ...model,
          prompt: (model.weekPrompt || weekPrompt).replace(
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
      const next = {
        start,
        text,
        updated: new Date().toISOString(),
        source: weekSource(pages),
      };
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
      ctrl.current = null;
      lock(false);
    }
  }
  const ai = mode ? (
    config.model ? (
      <button
        className="plain topAction"
        disabled={deleting}
        onClick={() => (busy ? ctrl.current?.abort() : void generate())}
      >
        {busy
          ? t("取消起稿", "Cancel drafting")
          : value.trim()
            ? t("重新生成", "Regenerate")
            : t("用 AI 起稿", "Draft with AI")}
      </button>
    ) : (
      <Link className="plain topAction" to="/settings?panel=model">
        {t("连接 AI 模型", "Connect AI model")}
      </Link>
    )
  ) : null;
  async function removeNote() {
    if (busy || deletingRef.current || (!base.current && !draft.current.trim()))
      return;
    if (
      !confirm(
        t(
          "删除周记后无法恢复，确定删除？",
          "Delete this weekly journal permanently?",
        ),
      )
    )
      return;
    deletingRef.current = true;
    setDeleting(true);
    clearTimeout(pending.current);
    pending.current = undefined;
    try {
      await queue.current;
      await db.transaction("rw", db.weeks, async () => {
        const current = await db.weeks.get(start);
        if (JSON.stringify(current) !== JSON.stringify(base.current))
          throw Error("conflict");
        await db.weeks.delete(start);
      });
      base.current = undefined;
      draft.current = "";
      setValue("");
      showPreview(false);
      list(false);
      setStatus("");
      go(start);
    } catch {
      setStatus(t("删除失败，请重试。", "Could not delete it. Try again."));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }
  if (mode)
    return (
      <div className="journal sheet fullEditor journalEditor reviewDraft">
        <div className="between">
          <button
            className="plain"
            disabled={busy || deleting}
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
            {ai}
            <EntryMenu>
              <button
                disabled={!value.trim()}
                onClick={() => void copyMarkdown(value, setStatus)}
              >
                <ActionIcon kind="copy" />
                {t("复制", "Copy")}
              </button>
              <button
                className="danger"
                disabled={busy || deleting || (!value.trim() && !note)}
                onClick={() => void removeNote()}
              >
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
            <span className="reviewDraftCount">
              {Array.from(value).length}
              {t(" 字", " chars")}
            </span>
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
                onEdit={(offset) =>
                  openAtCaret(() => showPreview(false), editor, offset)
                }
              />
            ) : (
              <textarea
                autoFocus={!busy && !value.trim()}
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
                readOnly={busy || deleting}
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
      </div>
    );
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
  const rhythm = (
    <Rhythm
      caption={t(
        "节奏 · 深浅 = 当天字数，点格子进入当天",
        "Rhythm · shade shows characters that day; tap a cell to open it",
      )}
      cells={cells}
    />
  );
  const figures = [
    {
      key: "days",
      value: pages.length + t(" 天", " days"),
      label: t("记录", "Recorded"),
      rows: pages.map((page) => ({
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
  ];
  const toTidy = pages.filter((p) => !usable(p));
  async function organizeWeek() {
    if (batch.current || !toTidy.length) return;
    if (
      !confirm(
        t(
          `将向 ${endpoint(config.base)} 逐日发送 ${toTidy.length} 天的日记原文，已有的过期整理稿将被替换。继续吗？`,
          `Send ${toTidy.length} diary entries separately to ${endpoint(config.base)}? Outdated drafts will be replaced.`,
        ),
      )
    )
      return;
    const controller = new AbortController();
    batch.current = controller;
    const model = config;
    const { generate: complete } = createGeneration(model, 90000);
    let completed = 0;
    try {
      for (const page of toTidy) {
        controller.signal.throwIfAborted();
        setBatchStatus(
          t(
            `正在整理 ${completed + 1}/${toTidy.length} · ${page.day}`,
            `Organizing ${completed + 1}/${toTidy.length} · ${page.day}`,
          ),
        );
        const summary = await complete(model, controller.signal, {
          day: page.day,
          entries: page.entries.map((entry) => entry.text),
        });
        controller.signal.throwIfAborted();
        await save({ ...snapshot(page), summary, stale: false }, page.version);
        completed++;
      }
      setBatchStatus(
        t(`已整理 ${completed} 天`, `Organized ${completed} days`),
      );
    } catch (error) {
      setBatchStatus(
        t(`已整理 ${completed} 天 · `, `Organized ${completed} days · `) +
          failure(error, controller.signal),
      );
    } finally {
      batch.current = null;
    }
  }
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
  const dailyRows = pages.map((p) => ({
    key: p.day,
    label: dateName(p.day) + " " + weekday(p.day),
    text: p.summary,
    hint: p.stale
      ? t("整理稿可更新", "Draft can be updated")
      : t("尚未生成", "Not generated"),
    to: "/today?day=" + p.day + "&summary=1",
  }));
  const organizeAction = batch.current ? (
    <button className="plain topAction" onClick={() => batch.current?.abort()}>
      {t("取消整理", "Cancel organizing")}
    </button>
  ) : toTidy.length > 0 && config.model ? (
    <button className="plain topAction" onClick={() => void organizeWeek()}>
      {t(
        `全部整理（${toTidy.length} 天）`,
        `Organize all (${toTidy.length} days)`,
      )}
    </button>
  ) : null;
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
      {compact && rhythm}
      {compact && (
        <section className="weekOverview">
          <button
            className="memoryRow"
            onClick={() => {
              showPreview(!!note?.text);
              go(start, "write");
            }}
            aria-label={
              note?.text ? t("编辑", "Edit") : t("写周记", "Write journal")
            }
          >
            <ActionIcon kind="book" />
            <span>
              <b>{t("我的周记", "My weekly journal")}</b>
              <small>
                {note?.text
                  ? excerptOf(note.text)
                  : t("本周还没写。", "No journal for this week yet.")}
              </small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
          <details>
            <summary className="memoryRow">
              <ActionIcon kind="list" />
              <span>
                <b>{t("每日整理", "Daily recaps")}</b>
                <small>
                  {t(
                    "将本周的日记整理成要点。",
                    "Organize this week’s entries into key points.",
                  )}
                </small>
              </span>
              <span aria-hidden="true">›</span>
            </summary>
            <div className="weekDaily memoryContent">
              {organizeAction && (
                <div className="periodActions">{organizeAction}</div>
              )}
              <ChildSummaries
                title={t("每日整理", "Daily recaps")}
                rows={dailyRows}
              />
              {!dailyRows.length && (
                <p>{t("本周暂无日记。", "No diary entries this week.")}</p>
              )}
            </div>
          </details>
        </section>
      )}
      {batchStatus && <p role="status">{batchStatus}</p>}
      {!compact && (
        <div className="weeklyDetails">
          {organizeAction && (
            <div className="periodActions">{organizeAction}</div>
          )}
          <Figures key={start} items={figures} />
          {rhythm}
          {note?.text ? (
            <ReviewCard
              title={t("周记", "Weekly journal")}
              editLabel={t("编辑", "Edit")}
              text={note.text}
              meta={
                t("更新于 ", "Updated ") +
                new Date(note.updated).toLocaleDateString(t("zh-CN", "en"), {
                  month: "long",
                  day: "numeric",
                })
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
            />
          )}
          <ChildSummaries
            title={t("每日整理", "Daily recaps")}
            rows={dailyRows}
          />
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
      )}
      <Memories today={today} />
    </div>
  );
}
