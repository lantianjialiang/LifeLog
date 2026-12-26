import { useLayoutEffect, useRef, useState } from "react";
import { db, type Review } from "../infra/db/local";
import { JournalPreview } from "./Reading";
import { useGrowingTextarea } from "./useGrowingTextarea";
import { registerEditor } from "./backupFlush";
import { t } from "./language";

export function PeriodText({
  saved,
  id,
  source,
  disabled,
  label,
  preview,
}: {
  saved?: Review;
  id: string;
  source: string;
  disabled: boolean;
  label: string;
  preview?: string;
}) {
  const [value, edit] = useState<string | null>(null);
  const [status, message] = useState("");
  const [saving, lock] = useState(false);
  const input = useGrowingTextarea(value ?? "");
  const base = useRef(saved);
  const pending = useRef<(() => Promise<void>) | null>(null);
  const writing = useRef<Promise<void> | null>(null);
  useLayoutEffect(() => {
    const flush = () =>
      pending.current?.() ?? writing.current ?? Promise.resolve();
    const hide = () => {
      if (document.hidden) void flush();
    };
    const unregister = registerEditor(flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      void flush();
      unregister();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  function change(text: string) {
    edit(text);
    message("");
    pending.current = () => {
      pending.current = null;
      const before = base.current;
      if (text === (before?.text ?? "") || !text.trim()) {
        edit(null);
        if (before && !text.trim())
          message(t("内容为空，已保留原文", "Empty edit · Original kept"));
        return Promise.resolve();
      }
      lock(true);
      const next: Review = {
        id,
        text,
        source: before?.source ?? source,
        revision: crypto.randomUUID(),
        generatedAt: Date.now(),
      };
      const write = db
        .transaction("rw", db.reviews, async () => {
          const current = await db.reviews.get(id);
          if (current?.revision !== before?.revision) throw Error("conflict");
          await db.reviews.put(next);
        })
        .then(() => {
          base.current = next;
          edit(null);
          message(t("已自动保存", "Saved"));
        })
        .catch(() => {
          message(
            t(
              "保存失败，请复制内容后重新打开。",
              "Save failed. Copy your text before reopening.",
            ),
          );
        })
        .finally(() => {
          lock(false);
          writing.current = null;
        });
      writing.current = write;
      return write;
    };
  }
  return (
    <div className="periodText">
      {value === null ? (
        <JournalPreview
          label={label}
          disabled={disabled || saving}
          className={!saved ? "empty" : ""}
          text={preview || saved?.text || t("点击落笔", "Tap to write")}
          onEdit={() => {
            base.current = saved;
            message("");
            edit(saved?.text ?? "");
          }}
        />
      ) : (
        <textarea
          ref={input}
          autoFocus
          readOnly={saving}
          aria-label={label}
          value={value}
          onChange={(e) => change(e.target.value)}
          onBlur={() => {
            if (pending.current) void pending.current();
            else if (!writing.current && !status) edit(null);
          }}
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
      {status && <p role="status">{status}</p>}
    </div>
  );
}
