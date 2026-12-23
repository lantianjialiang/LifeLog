import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { z } from "zod";
import { db, bodyOf, type Weekly as Note } from "../infra/db/local";
import { range, shiftDay, weekNumber } from "../domain/dates";
import { usable } from "../features/review/reviews";
import { endpoint, request, weekPrompt, failure } from "../infra/ai/local";
import { dateName } from "./DayHeader";
import { config } from "./Model";
import { Stats } from "./Stats";
import { Reading } from "./Reading";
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
  return <Week key={start} {...data} end={end} mode={mode} go={go} />;
}

function Week({
  start,
  end,
  pages,
  note,
  mode,
  go,
}: {
  start: string;
  end: string;
  pages: Parameters<typeof Stats>[0]["days"];
  note?: Note;
  mode: string | null;
  go: (day: string, mode?: string) => void;
}) {
  const [value, setValue] = useState(note?.text ?? "");
  const [status, setStatus] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [listing, list] = useState(false);
  const [openDay, showDay] = useState<string | null>(null);
  const [busy, lock] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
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
        setStatus(t("已自动保存", "Saved"));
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
    window.addEventListener("pagehide", savePending);
    document.addEventListener("visibilitychange", savePending);
    return () => {
      savePending();
      ctrl.current?.abort();
      window.removeEventListener("pagehide", savePending);
      document.removeEventListener("visibilitychange", savePending);
    };
  }, []); // The editor is keyed by its week.
  function change(text: string) {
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
    if (
      !confirm(
        t(
          `将向 ${endpoint(config.base)} 发送 ${sources.length} 天的 AI 整理稿。${skip}起稿会先预览，继续吗？`,
          `Send ${sources.length} daily AI drafts to ${endpoint(config.base)}?${skip} Review the result before using it.`,
        ),
      )
    )
      return;
    const c = new AbortController();
    ctrl.current = c;
    const timeout = setTimeout(() => c.abort("timeout"), 90000);
    lock(true);
    setStatus(t("正在起稿…", "Drafting…"));
    try {
      setPreview(
        await request(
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
        ),
      );
      setStatus("");
    } catch (error) {
      setStatus(failure(error, c.signal));
    } finally {
      clearTimeout(timeout);
      ctrl.current = null;
      lock(false);
    }
  }
  const ai = config.model ? (
    <button
      className="soft"
      onClick={() => (busy ? ctrl.current?.abort() : void generate())}
    >
      {busy
        ? t("取消起稿", "Cancel drafting")
        : mode
          ? t("AI 起稿", "Draft with AI")
          : t("用 AI 起稿", "Draft with AI")}
    </button>
  ) : (
    <Link className="btn soft" to="/settings">
      {t("连接 AI 模型", "Connect AI model")}
    </Link>
  );

  if (mode)
    return (
      <div className="journal sheet fullEditor weeklyEditor">
        <div className="between">
          <button
            className="plain"
            onClick={async () => {
              if (await flush()) {
                ctrl.current?.abort();
                setPreview(null);
                list(false);
                go(start);
              }
            }}
          >
            {t("‹ 回顾", "‹ Review")}
          </button>
          <div className="journalActions">
            <button
              className="soft"
              aria-expanded={listing}
              onClick={() => list(!listing)}
            >
              {t("本周日记", "This week")}
            </button>
            {ai}
          </div>
        </div>
        <h2 className="dateTitle">
          {t(`第${number}周周记`, `Week ${number} journal`)}
        </h2>
        <p role="status">
          {dates} · {status || t("自动保存", "Autosaves")}
        </p>
        {listing && (
          <div className="weekDays">
            {pages.length ? (
              pages.map((p) => {
                const expanded = openDay === p.day;
                return (
                  <div key={p.day} className="weekDay">
                    <button
                      className="lineRow"
                      aria-expanded={expanded}
                      onClick={() => showDay(expanded ? null : p.day)}
                    >
                      {dateName(p.day)}
                      <span className="weekDayToggle">
                        {expanded ? t("收起", "Hide") : t("查看", "View")}
                        <i
                          aria-hidden="true"
                          className={expanded ? "open" : ""}
                        >
                          ›
                        </i>
                      </span>
                    </button>
                    {expanded && (
                      <section className="weekDayView">
                        <h3>{t("日记原文", "Entry")}</h3>
                        <p className="original">{bodyOf(p)}</p>
                        {p.summary.trim() && (
                          <>
                            <h3>{t("AI 整理稿", "AI draft")}</h3>
                            <Reading text={p.summary} daily />
                          </>
                        )}
                        <button
                          className="soft"
                          onClick={() => {
                            showDay(null);
                            list(false);
                            editor.current?.scrollIntoView({
                              block: "center",
                            });
                          }}
                        >
                          {t("返回周记", "Back to journal")}
                        </button>
                      </section>
                    )}
                  </div>
                );
              })
            ) : (
              <p>{t("本周暂无日记。", "No diary entries this week.")}</p>
            )}
          </div>
        )}
        {preview !== null && (
          <section className="weeklyPreview">
            <h2>{t("起稿预览", "Draft preview")}</h2>
            <div className="prose">{preview}</div>
            <div className="sheetActions">
              <button className="soft" onClick={() => setPreview(null)}>
                {t("取消", "Cancel")}
              </button>
              <button
                className="primary"
                onClick={() => {
                  change(
                    value.trim() ? value.trimEnd() + "\n\n" + preview : preview,
                  );
                  setPreview(null);
                }}
              >
                {value.trim()
                  ? t("追加到周记", "Append to journal")
                  : t("使用此稿", "Use this draft")}
              </button>
            </div>
          </section>
        )}
        <textarea
          ref={editor}
          aria-label={t("周记正文", "Weekly journal text")}
          value={value}
          onChange={(e) => change(e.target.value)}
          placeholder={t(
            "写下这一周想记住的事。",
            "What would you like to remember from this week?",
          )}
        />
      </div>
    );
  return (
    <div className="weeklyReview">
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
      <Stats days={pages} monthly />
      <section>
        <h2>{t("我的周记", "My weekly journal")}</h2>
        <p className="weekExcerpt">
          {note?.text || t("本周还没写。", "No journal for this week yet.")}
        </p>
        <div className="sheetActions">
          <button className="primary" onClick={() => go(start, "write")}>
            {note
              ? t("编辑周记", "Edit journal")
              : t("写周记", "Write journal")}
          </button>
          {config.model ? (
            <button
              className="soft"
              onClick={() => {
                go(start, "write");
                void generate();
              }}
            >
              {t("用 AI 起稿", "Draft with AI")}
            </button>
          ) : (
            ai
          )}
        </div>
      </section>
      <section>
        <h2>{t("记录分布", "Diary activity")}</h2>
        <div className="weekDistribution">
          {Array.from({ length: 7 }, (_, i) => {
            const day = shiftDay(start, i);
            return (
              <Link
                key={day}
                aria-label={day}
                to={"/today?day=" + day}
                className={pages.some((p) => p.day === day) ? "filled" : ""}
              >
                {t(
                  "一二三四五六日"[i]!,
                  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]!,
                )}
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
