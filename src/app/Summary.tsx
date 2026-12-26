import { ActionIcon } from "./ActionIcon";
import { t, locale } from "./language";
import { useGrowingTextarea } from "./useGrowingTextarea";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { config, useConnection, setConnection } from "./Model";
import { Reading } from "./Reading";
import { request, failure } from "../infra/ai/local";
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

export function ConnectModel() {
  return (
    <Link className="btn summaryOption" to="/settings?panel=model">
      <ActionIcon kind="connect" />
      {t("连接 AI 模型", "Connect AI model")}
      <RowArrow />
    </Link>
  );
}

export function Summary({
  data,
  disabled,
  commit,
  onSaving,
}: {
  data: Content;
  disabled: boolean;
  commit: (next: Content) => Promise<void>;
  onSaving?: (busy: boolean) => void;
}) {
  const status = useConnection();
  const [editor, edit] = useState<string | null>(null);
  const input = useGrowingTextarea(editor ?? "");
  const [info, msg] = useState("");
  const [error, setError] = useState("");
  const [busy, lock] = useState(false);
  const [saving, setSaving] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => controller.current?.abort(), []);
  useLayoutEffect(() => {
    if (disabled) controller.current?.abort();
  }, [disabled]);

  async function generate() {
    if (disabled || busy || saving) return;
    if (
      data.summary &&
      !confirm(
        t(
          "生成新总结并替换已有总结？",
          "Generate a new summary and replace the current one?",
        ),
      )
    )
      return;
    lock(true);
    setError("");
    msg(t("正在整理日记…", "Creating AI draft…"));
    const c = new AbortController();
    controller.current = c;
    const timer = setTimeout(() => c.abort("timeout"), 90000);
    try {
      const result = await request(config, c.signal, {
        day: data.day,
        entries: data.entries.map((entry) => entry.text),
      });
      c.signal.throwIfAborted();
      setConnection(
        t("连接成功 · ", "Connected · ") +
          new Date().toLocaleTimeString(locale()),
      );
      clearTimeout(timer);
      controller.current = null;
      await save(result);
    } catch (error) {
      if (!c.signal.aborted || c.signal.reason === "timeout")
        setConnection(t("请检查连接", "Check connection"));
      msg(failure(error, c.signal));
    } finally {
      clearTimeout(timer);
      controller.current = null;
      lock(false);
    }
  }

  async function save(text: string) {
    setSaving(true);
    msg(t("正在保存总结…", "Saving summary…"));
    onSaving?.(true);
    setError("");
    try {
      await commit({ ...data, summary: text, stale: false });
      edit(null);
      msg(t("AI 总结已保存", "AI summary saved"));
    } catch {
      msg("");
      setError(
        t(
          "总结保存失败。请检查存储空间或其他标签页的修改。",
          "The summary could not be saved. Check storage space or changes in other tabs.",
        ),
      );
    } finally {
      setSaving(false);
      onSaving?.(false);
    }
  }

  const copy = () =>
    void navigator.clipboard
      .writeText(data.summary)
      .then(() => msg(t("已复制", "Copied")))
      .catch(() =>
        msg(
          t("复制失败，请手动复制", "Copy failed. Select the text to copy it."),
        ),
      );

  return (
    <section className="summaryCard">
      <AIHead
        description={config.model ? config.model + " · " + status : undefined}
      />
      {data.stale && (
        <p>
          {t(
            "原文已变化，请核对旧总结。",
            "The original changed. Review the previous summary.",
          )}
        </p>
      )}
      {data.summary && <Reading daily text={data.summary} />}
      {info && <p role="status">{info}</p>}
      {error && <p role="alert">{error}</p>}
      {editor !== null ? (
        <>
          <textarea
            ref={input}
            aria-label={t("AI 总结", "AI summary")}
            readOnly={saving || disabled}
            autoFocus
            value={editor}
            onChange={(e) => edit(e.target.value)}
          />
          <div className="summaryActions">
            <button
              className="primary"
              disabled={disabled || saving || !editor.trim()}
              onClick={() => void save(editor)}
            >
              <ActionIcon kind="save" />
              {t("保存总结", "Save summary")}
            </button>
            <button
              disabled={saving}
              onClick={() => {
                edit(null);
                msg("");
                setError("");
              }}
            >
              {t("放弃", "Discard")}
            </button>
          </div>
        </>
      ) : (
        <div className="summaryActions summaryChoices">
          {saving ? null : busy ? (
            <button onClick={() => controller.current?.abort()}>
              <ActionIcon kind="cancel" />
              {t("取消生成", "Cancel generation")}
            </button>
          ) : config.model ? (
            <button
              className="summaryOption"
              disabled={disabled || !data.entries.length}
              onClick={() => void generate()}
            >
              <ActionIcon kind="ai" />
              {t("生成总结", "Generate summary")}
            </button>
          ) : (
            <ConnectModel />
          )}
          {data.summary && (
            <button
              className="summaryOption"
              disabled={disabled || busy}
              onClick={() => {
                msg("");
                setError("");
                edit(data.summary);
              }}
            >
              <ActionIcon kind="edit" />
              {t("编辑总结", "Edit summary")}
              <RowArrow />
            </button>
          )}
          {data.summary && (
            <button className="summaryOption" onClick={copy}>
              <ActionIcon kind="copy" />
              {t("复制", "Copy")}
            </button>
          )}
        </div>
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
}: {
  to: string;
  description?: string;
}) {
  return (
    <section>
      <AIHead description={description} />
      <Link className="btn soft" to={to}>
        <ActionIcon kind="ai" />
        {t("AI 总结", "AI summary")}
      </Link>
    </section>
  );
}
