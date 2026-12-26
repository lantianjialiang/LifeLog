import { registerEditor } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { useSearchParams, Link } from "react-router-dom";
import { MobileEditor } from "./MobileEditor";
import { discard } from "../infra/db/local";
import { useGrowingTextarea } from "./useGrowingTextarea";
import { DayHeader } from "./DayHeader";
import { Summary } from "./Summary";
import { useState, useEffect, useRef } from "react";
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
export function Editor({
  initial,
  today,
  focus,
  onDay,
}: {
  initial: string | null;
  today: string;
  focus?: boolean;
  onDay?: (day: string) => void;
}) {
  const [day, set] = useState(z.iso.date().safeParse(initial).data ?? today);
  const [mobile, resize] = useState(
    () => matchMedia("(max-width:880px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(max-width:880px)");
    const change = () => resize(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  const data = useLiveQuery(
    async () => ({
      page: await db.pages.get(day),
      saved: await db.drafts.get(day),
      day,
    }),
    [day],
  );
  useEffect(() => {
    onDay?.(day);
  }, [day, onDay]);
  const [params] = useSearchParams();
  const summary = params.has("summary");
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
        <Link className="btn soft" to="/today" onClick={() => set(today)}>
          {t("回到今天", "Back to today")}
        </Link>
      </section>
    );
  if (summary && data?.day === day && !data.page)
    return (
      <div className="journal sheet">
        <Link className="plain" to={"/calendar?day=" + day}>
          {t(" ‹ 返回日历 ", " ‹ Calendar ")}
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
    return data?.day === day ? (
      <MobileEditor
        key={day}
        {...data}
        today={today}
        select={set}
        fromCalendar={summary}
        focus={focus && !summary}
      />
    ) : null;
  return (
    <>
      <DayHeader day={day} today={today} set={set} />
      {data?.day === day ? (
        <Form key={day} {...data} focus={focus} />
      ) : (
        <p>{t(" 加载中… ", " Loading… ")}</p>
      )}
    </>
  );
}
function Form({
  day,
  page,
  saved,
  focus,
}: {
  day: string;
  page?: Page;
  saved?: Draft;
  focus?: boolean;
}) {
  const [base, setBase] = useState(page);
  const data = base ?? blank(day);
  const original = bodyOf(data);
  const [text, setText] = useState(saved?.text ?? original);
  const dirty = text !== original;
  const [info, msg] = useState(
    saved
      ? t("已恢复草稿", "Draft restored")
      : original
        ? t("已载入当天日记", "Entry loaded")
        : "",
  );
  const [summaryError, setSummaryError] = useState(false);
  const [busy, lock] = useState(false);
  const token = useRef(saved?.token);
  const queue = useRef(Promise.resolve());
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
          const next = crypto.randomUUID();
          await draft(
            {
              day,
              base: version,
              text: draftText,
              token: next,
            },
            token.current,
          );
          token.current = draftText ? next : undefined;
          if (!pending.current)
            msg(
              draftText
                ? t("草稿已保存", "Draft saved")
                : value
                  ? t("已载入当天日记", "Entry loaded")
                  : "",
            );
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
  async function commit(next: Content, summaryOnly = false) {
    setSummaryError(false);
    lock(true);
    pending.current = undefined;
    try {
      await queue.current;
      const updated = await save(next, version, token.current);
      token.current = undefined;
      setBase(updated);
      setText(bodyOf(updated));
      if (!summaryOnly) msg(t("本地已保存", "Saved locally"));
    } catch {
      if (summaryOnly) setSummaryError(true);
      else
        msg(
          t(
            "保存失败，请保留输入，检查空间或其他标签页的修改。",
            "Save failed. Keep your text and check storage or changes in other tabs.",
          ),
        );
    } finally {
      lock(false);
    }
  }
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
  const inactive = busy || dirty;
  return (
    <>
      <section className="composer">
        <div className="checkIn">
          <h2>{t(" 今天过得怎么样？ ", " How was your day? ")}</h2>
          {base && (
            <details className="more" style={{ marginLeft: "auto", order: 1 }}>
              <summary aria-label={t("更多", "More")}>⋯</summary>
              <div>
                <button
                  className="danger"
                  disabled={inactive}
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          "移至最近删除？30 天内可恢复。",
                          "Move to Recently Deleted? You can restore it within 30 days.",
                        ),
                      )
                    )
                      void discard(base)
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
              </div>
            </details>
          )}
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
        </div>
        <textarea
          placeholder={t(
            "写点什么都可以，一句话也算。",
            "Write anything, even a single sentence.",
          )}
          ref={input}
          aria-label={t("日记原文", "Diary entry")}
          value={text}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
        />
        <div className="bar">
          <span className="count">
            <span role="status">
              {info || t("内容会自动保存", "Autosaves")}
            </span>{" "}
            · {Array.from(text).length}
            {t(" 字 ", " characters ")}
          </span>
          <button
            hidden={!dirty}
            className="primary actionFill"
            disabled={busy || !text.trim()}
            onClick={update}
          >
            <ActionIcon kind="save" />
            {original
              ? t("保存修改", "Save changes")
              : t("保存日记", "Save entry")}
          </button>
          {original && dirty && (
            <button disabled={busy} onClick={() => change(original)}>
              <ActionIcon kind="cancel" />
              {t(" 取消修改 ", " Discard changes ")}
            </button>
          )}
        </div>
      </section>
      <Summary
        key={version}
        data={data}
        disabled={inactive}
        saveFailed={summaryError}
        onEdit={() => setSummaryError(false)}
        commit={(next) => commit(next, true)}
      />
    </>
  );
}
