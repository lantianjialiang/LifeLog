import { EntryMenu } from "./EntryMenu";
import { Photos } from "./Photos";
import { registerEditor } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import {
  useSearchParams,
  useLocation,
  useNavigate,
  Link,
  Navigate,
} from "react-router-dom";
import {
  MobileEditor,
  draftSaved,
  entrySaved,
  unsavedEntry,
  type EditorSnapshot,
  type ResizePreparation,
} from "./MobileEditor";
import { discard } from "../infra/db/local";
import { useGrowingTextarea } from "./useGrowingTextarea";
import { DayHeader, DesktopWeek } from "./DayHeader";
import { Summary } from "./Summary";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { z } from "zod";
import {
  db,
  blank,
  bodyOf,
  withBody,
  save,
  draft,
  type Page,
  type Content,
  type Draft,
} from "../infra/db/local";

// A diary draft survives in-app history traversal, but opens as the original
// entry when it is the page the browser loaded.
const loadedLocationKey = window.history.state?.key;

export function Editor({
  initial,
  today,
  focus,
}: {
  initial: string | null;
  today: string;
  focus?: boolean;
}) {
  const day = z.iso.date().safeParse(initial).data ?? today;
  const [mobile, resize] = useState(
    () => matchMedia("(max-width:880px)").matches,
  );
  const prepareResize = useRef<ResizePreparation["current"]>(null);
  const [handoff, setHandoff] = useState<EditorSnapshot>();
  useEffect(() => {
    const media = matchMedia("(max-width:880px)");
    let active = true;
    let pending = false;
    async function change() {
      if (pending || media.matches === mobile) return;
      pending = true;
      try {
        const snapshot = await prepareResize.current?.();
        if (!active || media.matches === mobile) return;
        setHandoff(snapshot);
        resize(media.matches);
      } finally {
        pending = false;
      }
    }
    media.addEventListener("change", change);
    void change();
    return () => {
      active = false;
      media.removeEventListener("change", change);
    };
  }, [day, mobile]);
  const data = useLiveQuery(
    async () => ({
      page: await db.pages.get(day),
      saved: await db.drafts.get(day),
      day,
    }),
    [day],
  );
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const summary = params.has("summary");
  const fromCalendar = summary && params.get("summary") !== "diary";
  const editorData = handoff?.day === day ? handoff : data;
  function select(next: string) {
    if (next !== day) void navigate("/today?day=" + next, { replace: true });
  }
  if (
    summary &&
    !fromCalendar &&
    location.state?.fromWriting === true &&
    location.key === loadedLocationKey
  )
    return <Navigate to={"/today?day=" + day} replace />;
  if (day > today)
    return (
      <section className="journal sheet">
        <h2>{day}</h2>
        <p>{t("未来日期暂不能写日记。", "Future dates are read-only.")}</p>
        {data?.day === day && (
          <div className="prose">
            {data.page?.entries.map((e) => e.text).join("\n")}
            {"\n"}
            {data.page?.summary}
          </div>
        )}
        <Link className="btn soft" to="/today">
          {t("回到今天", "Back to today")}
        </Link>
      </section>
    );
  if (summary && data?.day === day && !data.page)
    return (
      <div className="journal sheet">
        <Link
          className="plain"
          to={(fromCalendar ? "/calendar" : "/today") + "?day=" + day}
        >
          {fromCalendar
            ? t(" ‹ 返回日历 ", " ‹ Calendar ")
            : t("返回日记", "Back to diary")}
        </Link>
        <h2>
          {day} · {t("AI 总结", "AI summary")}
        </h2>
        <p>
          {t(
            " 这一天还没有已保存的原文。 ",
            " There is no saved diary entry for this date. ",
          )}
        </p>
        <Link className="btn soft" to={"/today?day=" + day}>
          <ActionIcon kind="edit" />
          {t(" 写日记 ", " Write entry ")}
        </Link>
      </div>
    );
  if (mobile || summary)
    return editorData?.day === day ? (
      <MobileEditor
        key={day}
        {...editorData}
        today={today}
        select={select}
        summary={summary}
        fromCalendar={fromCalendar}
        focus={focus && !summary}
        prepareResize={prepareResize}
      />
    ) : null;
  return (
    <>
      <DayHeader day={day} today={today} set={select} />
      {editorData?.day === day ? (
        <Form
          key={day}
          {...editorData}
          today={today}
          select={select}
          focus={focus}
          prepareResize={prepareResize}
        />
      ) : (
        <p>{t(" 加载中… ", " Loading… ")}</p>
      )}
    </>
  );
}
function Form({
  day,
  today,
  select,
  page,
  saved,
  unsaved,
  focus,
  prepareResize,
}: {
  day: string;
  today: string;
  select: (day: string) => void;
  page?: Page;
  saved?: Draft;
  unsaved?: string;
  focus?: boolean;
  prepareResize: ResizePreparation;
}) {
  const [base, setBase] = useState(page);
  const data = base ?? blank(day);
  const original = bodyOf(data);
  const [text, setText] = useState(unsaved ?? saved?.text ?? original);
  const dirty = text !== original;
  const [info, msg] = useState(
    unsaved !== undefined
      ? unsavedEntry()
      : saved
        ? draftSaved()
        : original
          ? entrySaved()
          : "",
  );
  const [busy, lock] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [bodyRevision, reviseBody] = useState(0);
  const current = useRef(page);
  const currentDraft = useRef(saved);
  const queue = useRef(Promise.resolve());
  const persisted = useRef(saved?.text ?? original);
  const pending = useRef<(() => void) | undefined>(undefined);
  const input = useGrowingTextarea(text);
  const version = base?.version ?? 0;
  useEffect(() => {
    if (!focus) return;
    const el = input.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [focus, input]);
  function change(value: string) {
    setText(value);
    const draftText = value === original ? "" : value;
    msg(t("正在保存草稿…", "Saving draft…"));
    pending.current = () => {
      pending.current = undefined;
      queue.current = queue.current
        .then(async () => {
          const draftId = crypto.randomUUID();
          const next = {
            day,
            base: version,
            text: draftText,
            token: draftId,
          };
          await draft(next, currentDraft.current?.token);
          currentDraft.current = draftText ? next : undefined;
          persisted.current = draftText || original;
          if (!pending.current) {
            if (draftText) msg(draftSaved());
            else if (value !== original) msg(unsavedEntry());
            else msg(value ? entrySaved() : "");
          }
        })
        .catch(() =>
          msg(
            t(
              "草稿保存失败，请复制内容并检查空间或其他标签页。",
              "Draft save failed. Copy your text and check storage or other tabs.",
            ),
          ),
        );
    };
  }
  useEffect(() => {
    const timer = setTimeout(() => pending.current?.(), 500);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    const flush = () => pending.current?.();
    const unregister = registerEditor(() => {
      flush();
      return queue.current;
    });
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      flush();
      unregister();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
  function commit(next: Content, summaryOnly = false) {
    lock(true);
    pending.current = undefined;
    const write = queue.current.then(async () => {
      const updated = await save(next, version, currentDraft.current?.token);
      currentDraft.current = undefined;
      current.current = updated;
      setBase(updated);
      setText(bodyOf(updated));
      persisted.current = bodyOf(updated);
      if (!summaryOnly) {
        reviseBody((revision) => revision + 1);
        msg(entrySaved());
      }
    });
    queue.current = write
      .catch(() => {
        if (!summaryOnly)
          msg(
            t(
              "保存失败，请复制原文并检查空间或其他标签页。",
              "Save failed. Copy your entry and check storage or other tabs.",
            ),
          );
      })
      .finally(() => lock(false));
    return summaryOnly ? write : queue.current;
  }
  useLayoutEffect(() => {
    prepareResize.current = async () => {
      setResizing(true);
      pending.current?.();
      await queue.current;
      const unsaved = persisted.current !== text ? text : undefined;
      setResizing(false);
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
  }, [day, prepareResize, text]);
  function update() {
    if (new TextEncoder().encode(text).byteLength > 400 * 1024) {
      msg(
        t(
          "日记超过 400 KiB，请精简后保存。",
          "The entry exceeds 400 KiB. Shorten it before saving.",
        ),
      );
      return;
    }
    void commit(withBody(data, text));
  }
  const moods = [
    ["开心", "Happy"],
    ["平静", "Calm"],
    ["疲惫", "Tired"],
    ["烦躁", "Irritable"],
  ] as const;
  const mood =
    /^(?:心情：|Mood: )(开心|平静|疲惫|烦躁|Happy|Calm|Tired|Irritable)\n/.exec(
      text,
    );
  const active = moods.find(
    ([zh, en]) => mood?.[1] === zh || mood?.[1] === en,
  )?.[0];
  function selectMood(value: string) {
    const body = mood ? text.slice(mood[0].length) : text;
    const english = moods.find(([zh]) => zh === value)![1];
    change(
      value === active
        ? body
        : t("心情：", "Mood: ") + t(value, english) + "\n" + body,
    );
  }
  const inactive = busy || resizing || dirty;
  return (
    <div className="todayWorkspace">
      <section className="composer">
        <div className="checkIn">
          {base && (
            <EntryMenu>
              <button
                className="danger"
                disabled={inactive}
                onClick={() => {
                  if (
                    !confirm(
                      t(
                        "移至最近删除？30 天内可恢复。",
                        "Move to Recently Deleted? You can restore it within 30 days.",
                      ),
                    )
                  )
                    return;
                  // 先把待写入的草稿落盘，否则删除会被同一天的草稿挡住。
                  pending.current?.();
                  void queue.current
                    .then(() => discard(base))
                    .then(() => location.reload())
                    .catch(() =>
                      msg(
                        t(
                          "删除失败，请刷新重试。",
                          "Delete failed. Refresh and try again.",
                        ),
                      ),
                    );
                }}
              >
                <ActionIcon kind="trash" />
                {t(" 删除日记 ", " Delete entry ")}
              </button>
            </EntryMenu>
          )}
          <details className="moodPicker">
            <summary>
              {t("心情", "Mood")}
              {active
                ? " · " + t(active, moods.find(([zh]) => zh === active)![1])
                : ""}
              <span aria-hidden="true">⌄</span>
            </summary>
            <div role="group" aria-label={t("心情", "Mood")} className="moods">
              {moods.map(([value, label]) => (
                <button
                  key={value}
                  disabled={busy}
                  aria-pressed={active === value}
                  onClick={() => selectMood(value)}
                >
                  {t(value, label)}
                </button>
              ))}
            </div>
          </details>
        </div>
        <textarea
          placeholder={t(
            "写点什么都可以，一句话也算。",
            "Write anything, even a single sentence.",
          )}
          ref={input}
          aria-label={t("日记原文", "Diary entry")}
          value={text}
          readOnly={resizing}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
        />
        <div className="bar">
          <span className="count">
            <span role="status">
              {info || t("自动存草稿", "Drafts save automatically")}
            </span>{" "}
            · {Array.from(text).length}
            {t(" 字 ", " characters ")}
          </span>
          <button
            hidden={!dirty}
            className="primary actionFill"
            disabled={busy || resizing || !text.trim()}
            onClick={update}
          >
            <ActionIcon kind="save" />
            {original
              ? t("保存修改", "Save changes")
              : t("保存日记", "Save entry")}
          </button>
          {original && dirty && (
            <button
              disabled={busy || resizing}
              onClick={() => change(original)}
            >
              <ActionIcon kind="cancel" />
              {t(" 取消修改 ", " Discard changes ")}
            </button>
          )}
        </div>
        <Photos day={day} />
      </section>
      <div className="todayTools">
        <DesktopWeek day={day} today={today} set={select} />
        <Summary
          key={bodyRevision}
          data={data}
          disabled={inactive}
          commit={(next) => commit(next, true)}
        />
      </div>
    </div>
  );
}
