import { ActionIcon } from "./ActionIcon";
import { registerEditor } from "./backupFlush";
import { t, locale } from "./language";
import { useGrowingTextarea } from "./useGrowingTextarea";
import { openAtCaret } from "./editorCaret";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { config, useConnection, setConnection } from "./Model";
import { JournalPreview, Reading } from "./Reading";
import { failure } from "../infra/ai/local";
import { createGeneration } from "./generation";
import type { Content } from "../infra/db/local";
import "./summary.css";

function RowArrow() {
  return (
    <svg
      className="rowArrow"
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m8 5 5 5-5 5" />
    </svg>
  );
}

function ConnectModel({ plain = false }: { plain?: boolean }) {
  return (
    <Link
      className="btn summaryOption"
      to="/settings?panel=model"
      state={{ fromDiary: true }}
    >
      {!plain && <ActionIcon kind="connect" />}
      {t("连接 AI 模型", "Connect AI model")}
      {!plain && <RowArrow />}
    </Link>
  );
}

export type DraftStatus = {
  info: string;
  chars: number;
  stale: boolean;
  error: string;
};

export function Summary({
  data,
  disabled,
  commit,
  onSaving,
  registerCopy,
  registerGenerate,
  onBusy,
  onStatus,
  sheet = false,
}: {
  data: Content;
  disabled: boolean;
  commit: (next: Content) => Promise<void>;
  onSaving?: (busy: boolean) => void;
  registerCopy?: (copy: (() => void) | null) => void;
  registerGenerate?: (
    actions: { generate: () => void; cancel: () => void } | null,
  ) => void;
  onBusy?: (busy: boolean) => void;
  onStatus?: (status: DraftStatus) => void;
  sheet?: boolean;
}) {
  const status = useConnection();
  const [editor, edit] = useState<string | null>(null);
  const growingInput = useGrowingTextarea(editor ?? "");
  const fixedInput = useRef<HTMLTextAreaElement>(null);
  const input = sheet ? fixedInput : growingInput;
  const autosave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [info, msg] = useState("");
  const [error, setError] = useState("");
  const [busy, lock] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef<(() => Promise<void>) | null>(null);
  const writing = useRef<Promise<void> | null>(null);
  const controller = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    function flush() {
      return pending.current?.() ?? writing.current ?? Promise.resolve();
    }
    function flushOnHide() {
      if (document.visibilityState === "hidden") void flush();
    }
    function finishOnOutsidePress(event: PointerEvent) {
      const field = input.current;
      if (field && document.activeElement === field && event.target !== field)
        field.blur();
    }
    const unregister = registerEditor(flush);
    document.addEventListener("pointerdown", finishOnOutsidePress, true);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flushOnHide);
    return () => {
      clearTimeout(autosave.current);
      controller.current?.abort();
      void flush();
      unregister();
      document.removeEventListener("pointerdown", finishOnOutsidePress, true);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushOnHide);
    };
  }, [input]);
  useLayoutEffect(() => {
    if (disabled) controller.current?.abort();
  }, [disabled]);

  async function generate() {
    if (disabled || busy || (!sheet && saving)) return;
    if (
      (editor ?? data.summary) &&
      !confirm(
        t(
          "生成新总结并替换已有总结？",
          "Generate a new summary and replace the current one?",
        ),
      )
    )
      return;
    lock(true);
    const c = new AbortController();
    controller.current = c;
    if (sheet) {
      await (pending.current?.() ?? writing.current);
      if (pending.current || c.signal.aborted) {
        controller.current = null;
        lock(false);
        return;
      }
    }
    setError("");
    msg(t("正在整理日记…", "Creating AI draft…"));
    const generation = createGeneration(config, 90000);
    try {
      const result = await generation.generate(config, c.signal, {
        day: data.day,
        entries: data.entries.map((entry) => entry.text),
      });
      c.signal.throwIfAborted();
      setConnection(
        generation.usedAlternate()
          ? t(
              "默认模型生成失败 · 已用备用模型生成",
              "Default model failed · Generated with alternate model",
            )
          : t("连接成功 · ", "Connected · ") +
              new Date().toLocaleTimeString(locale()),
      );
      controller.current = null;
      await save(result, true);
    } catch (error) {
      if (!c.signal.aborted || c.signal.reason === "timeout")
        setConnection(t("请检查连接", "Check connection"));
      msg(failure(error, c.signal));
    } finally {
      controller.current = null;
      lock(false);
    }
  }

  async function save(text: string, generated = false) {
    setSaving(true);
    msg(t("正在保存总结…", "Saving summary…"));
    if (generated) onSaving?.(true);
    setError("");
    try {
      await commit({ ...data, summary: text, stale: false });
      if (generated || !sheet || document.activeElement !== input.current)
        edit(null);
      msg(t("AI 总结已保存", "AI summary saved"));
      return true;
    } catch {
      msg("");
      setError(
        t(
          "总结保存失败。请检查存储空间或其他标签页的修改。",
          "The summary could not be saved. Check storage space or changes in other tabs.",
        ),
      );
      return false;
    } finally {
      setSaving(false);
      if (generated) onSaving?.(false);
    }
  }

  function startEditing(offset = 0) {
    if (disabled || busy || saving) return;
    msg("");
    setError("");
    openAtCaret(() => edit(data.summary), input, offset);
  }

  function change(text: string) {
    edit(text);
    clearTimeout(autosave.current);
    const summary = text.trim() ? text : "";
    function persist() {
      clearTimeout(autosave.current);
      pending.current = null;
      const write = save(summary).then((saved) => {
        writing.current = null;
        if (!saved) pending.current = persist;
      });
      writing.current = write;
      return write;
    }
    pending.current = summary === data.summary ? null : persist;
    if (sheet) {
      msg(pending.current ? t("正在自动保存…", "Autosaving…") : "");
      if (pending.current) autosave.current = setTimeout(persist, 500);
    }
  }

  const copy = useCallback(
    () =>
      void navigator.clipboard
        .writeText(sheet ? (editor ?? data.summary) : data.summary)
        .then(() => msg(t("已复制", "Copied")))
        .catch(() =>
          msg(
            t(
              "复制失败，请手动复制",
              "Copy failed. Select the text to copy it.",
            ),
          ),
        ),
    [sheet, editor, data.summary],
  );
  const register = useRef(registerCopy);
  register.current = registerCopy;
  const generateRef = useRef<() => void>(() => {});
  generateRef.current = () => void generate();
  const cancelRef = useRef<() => void>(() => {});
  cancelRef.current = () => controller.current?.abort();
  const registerGen = useRef(registerGenerate);
  registerGen.current = registerGenerate;
  useEffect(() => {
    if (!sheet) return;
    register.current?.(copy);
    registerGen.current?.({
      generate: () => generateRef.current(),
      cancel: () => cancelRef.current(),
    });
    return () => {
      register.current?.(null);
      registerGen.current?.(null);
    };
  }, [copy, sheet]);
  useEffect(() => {
    if (sheet) onBusy?.(busy);
  }, [busy, sheet, onBusy]);

  const body =
    editor !== null ? (
      <textarea
        className={sheet ? "dailyDraftText" : "summaryText"}
        ref={input}
        aria-label={t("AI 总结", "AI summary")}
        readOnly={saving || disabled || busy}
        placeholder={sheet ? t("点击落笔", "Tap to write") : undefined}
        value={editor}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          if (pending.current) void pending.current();
          else if (!writing.current) edit(null);
        }}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            (e.ctrlKey || e.metaKey) &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    ) : sheet && data.summary ? (
      <JournalPreview
        text={data.summary}
        label={t("编辑总结内容", "Edit summary text")}
        onEdit={startEditing}
        disabled={disabled || busy || saving}
      />
    ) : disabled || busy || saving ? (
      data.summary && <Reading daily text={data.summary} />
    ) : (
      <div
        className="summaryPreview"
        role="button"
        tabIndex={0}
        aria-label={t("编辑总结内容", "Edit summary text")}
        onClick={(e) => {
          if (!(e.target instanceof Element && e.target.closest("a")))
            startEditing();
        }}
        onKeyDown={(e) => {
          if (
            e.target === e.currentTarget &&
            (e.key === "Enter" || e.key === " ")
          ) {
            e.preventDefault();
            startEditing();
          }
        }}
      >
        {data.summary ? (
          <Reading daily text={data.summary} />
        ) : (
          <p>{t("点击落笔", "Tap to write")}</p>
        )}
      </div>
    );

  const draftChars = Array.from(editor ?? data.summary).length;
  useEffect(() => {
    if (sheet)
      onStatus?.({
        info: info || t("自动保存", "Autosaved"),
        chars: draftChars,
        stale: data.stale,
        error,
      });
  }, [sheet, onStatus, info, draftChars, data.stale, error]);

  const actions = (
    <>
      {saving ? null : busy ? (
        <button disabled={saving} onClick={() => controller.current?.abort()}>
          <ActionIcon kind="cancel" />
          {t("取消生成", "Cancel generation")}
        </button>
      ) : config.model ? (
        <button
          className="summaryOption"
          disabled={disabled || !data.entries.length}
          onClick={() => void generate()}
        >
          <ActionIcon kind={data.summary ? "restore" : "ai"} />
          {data.summary
            ? t("重新生成", "Regenerate")
            : t("生成总结", "Generate summary")}
        </button>
      ) : (
        <ConnectModel />
      )}
      {data.summary && (
        <button
          className="summaryOption"
          disabled={!(editor ?? data.summary)}
          onClick={copy}
        >
          <ActionIcon kind="copy" />
          {t("复制", "Copy")}
        </button>
      )}
    </>
  );
  return (
    <section className={"summaryCard" + (sheet ? " dailyDraft" : "")}>
      {!sheet && (
        <>
          <AIHead
            description={
              config.model ? config.model + " · " + status : undefined
            }
          />
          {data.stale && (
            <p>
              {t(
                "原文已变化，请核对旧总结。",
                "The original changed. Review the previous summary.",
              )}
            </p>
          )}
        </>
      )}
      {sheet ? <div className="dailyDraftBody">{body}</div> : body}
      {!sheet && info && <p role="status">{info}</p>}
      {!sheet && error && <p role="alert">{error}</p>}
      {!sheet && editor === null && (
        <div className="summaryActions summaryChoices">{actions}</div>
      )}
    </section>
  );
}

function AIHead({ description }: { description?: string }) {
  return (
    <div className="aiHead">
      <ActionIcon kind="ai" />
      <div>
        <h3>{t("AI 总结", "AI summary")}</h3>
        <p>
          {description ||
            t(
              "连接模型后可生成总结",
              "Connect an AI model to generate a summary",
            )}
        </p>
      </div>
    </div>
  );
}
export function AICard({
  to,
  description,
  disabled,
}: {
  to: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <section>
      <AIHead description={description} />
      {disabled ? (
        <button className="btn soft" disabled>
          <ActionIcon kind="ai" />
          {t("AI 总结", "AI summary")}
        </button>
      ) : (
        <Link className="btn soft" to={to}>
          <ActionIcon kind="ai" />
          {t("AI 总结", "AI summary")}
        </Link>
      )}
    </section>
  );
}
