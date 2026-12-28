import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { db, type Review } from "../infra/db/local";
import { JournalPreview } from "./Reading";
import { openAtCaret } from "./editorCaret";
import { copyMarkdown } from "./ReviewDraft";
import { ActionIcon } from "./ActionIcon";
import { EntryMenu } from "./EntryMenu";
import { registerEditor } from "./backupFlush";
import { t } from "./language";

export function PeriodText({
  saved,
  id,
  source,
  disabled,
  label,
  title,
  renderAction,
  info,
  onBack,
}: {
  saved?: Review;
  id: string;
  source: string;
  disabled: boolean;
  label: string;
  title: string;
  renderAction: (
    prepare: () => Promise<Review | undefined | false>,
  ) => ReactNode;
  info: string;
  onBack: () => void;
}) {
  const [value, edit] = useState<string | null>(saved ? null : "");
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [status, message] = useState("");
  const base = useRef(saved);
  const draft = useRef(value);
  const queue = useRef(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pressingTool = useRef(false);
  const editor = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (draft.current === null) base.current = saved;
  }, [saved]);

  function flush() {
    clearTimeout(timer.current);
    const text = draft.current;
    if (text === null || deletingRef.current) return queue.current;
    queue.current = queue.current
      .then(async () => {
        const before = base.current;
        if (!text.trim() || text === (before?.text ?? "")) return true;
        const next: Review = {
          id,
          text,
          source: before?.source ?? source,
          revision: crypto.randomUUID(),
          generatedAt: Date.now(),
        };
        await db.transaction("rw", db.reviews, async () => {
          const current = await db.reviews.get(id);
          if (current?.revision !== before?.revision) throw Error("conflict");
          await db.reviews.put(next);
        });
        base.current = next;
        if (draft.current === text) message(t("已自动保存", "Saved"));
        return true;
      })
      .catch(() => {
        message(
          t(
            "保存失败，请复制内容后重新打开。",
            "Save failed. Copy your text before reopening.",
          ),
        );
        return false;
      });
    return queue.current;
  }
  useLayoutEffect(() => {
    const save = async () => {
      await flush();
    };
    const hide = () => {
      if (document.hidden) void save();
    };
    const unregister = registerEditor(save);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hide);
    return () => {
      void save();
      unregister();
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [id]);
  async function finish() {
    if (pressingTool.current) return;
    const text = draft.current;
    if (!(await flush()) || text !== draft.current) return;
    if (text !== null && !text.trim() && base.current)
      message(t("内容为空，已保留原文", "Empty edit · Original kept"));
    draft.current = null;
    edit(null);
  }

  async function remove() {
    if (
      disabled ||
      deletingRef.current ||
      (!base.current && !draft.current?.trim())
    )
      return;
    if (
      !confirm(
        t(
          "删除后无法恢复，确定删除？",
          "Deleting this cannot be undone. Continue?",
        ),
      )
    )
      return;
    deletingRef.current = true;
    setDeleting(true);
    clearTimeout(timer.current);
    try {
      await queue.current;
      await db.transaction("rw", db.reviews, async () => {
        const current = await db.reviews.get(id);
        if (current?.revision !== base.current?.revision)
          throw Error("conflict");
        await db.reviews.delete(id);
      });
      base.current = undefined;
      draft.current = null;
      onBack();
    } catch {
      message(t("删除失败，请重试。", "Could not delete it. Try again."));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }

  return (
    <div className="journal sheet fullEditor journalEditor reviewDraft">
      <div className="between">
        <button
          className="plain"
          disabled={disabled || deleting}
          onClick={async () => {
            if (await flush()) onBack();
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
          {renderAction(async () => {
            if (deletingRef.current) return false;
            if (!(await flush())) return false;
            draft.current = null;
            edit(null);
            return base.current;
          })}
          <EntryMenu>
            <button
              disabled={!(value ?? saved?.text ?? "").trim()}
              onClick={() =>
                void copyMarkdown(value ?? saved?.text ?? "", message)
              }
            >
              <ActionIcon kind="copy" />
              {t("复制", "Copy")}
            </button>
            <button
              className="danger"
              disabled={disabled || deleting || (!saved && !value?.trim())}
              onClick={() => void remove()}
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
          {status || t("修改自动保存", "Edits save automatically")}
          <span className="reviewDraftCount">
            {Array.from(value ?? saved?.text ?? "").length}
            {t(" 字", " chars")}
          </span>
        </p>
        {info && <p role="status">{info}</p>}
        <div className="periodText">
          {value === null ? (
            <JournalPreview
              label={label}
              disabled={disabled || deleting}
              text={saved?.text || t("点击落笔", "Tap to write")}
              onEdit={(offset) => {
                base.current = saved;
                draft.current = saved?.text ?? "";
                openAtCaret(() => edit(draft.current), editor, offset);
                message("");
              }}
            />
          ) : (
            <textarea
              autoFocus={!saved}
              ref={editor}
              aria-label={label}
              placeholder={t("在这里写下回顾…", "Write your reflections here…")}
              readOnly={disabled || deleting}
              value={value}
              onChange={(e) => {
                draft.current = e.target.value;
                edit(e.target.value);
                clearTimeout(timer.current);
                timer.current = setTimeout(() => void flush(), 500);
              }}
              onBlur={() => void finish()}
              onKeyDown={(e) => {
                if (
                  !e.nativeEvent.isComposing &&
                  (e.metaKey || e.ctrlKey) &&
                  e.key === "Enter"
                )
                  e.currentTarget.blur();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
