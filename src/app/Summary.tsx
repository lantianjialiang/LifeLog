import { ActionIcon } from "./ActionIcon";
import { t, locale } from "./language";
import { useGrowingTextarea } from "./useGrowingTextarea";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { config, useConnection, setConnection } from "./Model";
import { request, failure } from "../infra/ai/local";
import type { Content } from "../infra/db/local";
export function Summary({
  data,
  disabled,
  saveFailed,
  onEdit,
  commit,
}: {
  data: Content;
  disabled: boolean;
  saveFailed: boolean;
  onEdit?: () => void;
  commit: (p: Content) => Promise<void>;
}) {
  const status = useConnection();
  const [text, set] = useState(data.summary);
  const input = useGrowingTextarea(text);
  const saved = !!text && text === data.summary && !data.stale;
  const [info, msg] = useState("");
  const [busy, lock] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function generate() {
    lock(true);
    msg(t("正在整理日记…", "Creating AI draft…"));
    const c = new AbortController();
    controller.current = c;
    const timer = setTimeout(() => c.abort("timeout"), 90000);
    try {
      const result = await request(config, c.signal, {
        day: data.day,
        entries: data.entries.map((e) => e.text),
      });
      setConnection(
        t("连接成功 · ", "Connected · ") +
          new Date().toLocaleTimeString(locale()),
      );
      set(result);
      msg(
        t("请核对预览，确认后保存总结。", "Review the preview before saving."),
      );
    } catch (error) {
      if (!c.signal.aborted || c.signal.reason === "timeout")
        setConnection(t("请检查连接", "Check connection"));
      msg(failure(error, c.signal));
    } finally {
      clearTimeout(timer);
      lock(false);
    }
  }

  return (
    <section className="summaryCard">
      <AIHead
        description={config.model ? config.model + " · " + status : undefined}
      />
      {!config.model ? (
        <Link className="btn soft" to="/settings?panel=model">
          <ActionIcon kind="connect" />
          {t(" 连接 AI 模型 ", " Connect AI model ")}
        </Link>
      ) : busy ? (
        <button onClick={() => controller.current?.abort()}>
          <ActionIcon kind="cancel" />
          {t(" 取消生成 ", " Cancel generation ")}
        </button>
      ) : (
        <button
          className="soft actionFill"
          disabled={disabled || !data.entries.length}
          onClick={() => void generate()}
        >
          <ActionIcon kind="ai" />
          {t(" 生成每日摘要 ", " Generate daily summary ")}
        </button>
      )}
      {info && <p role="status">{info}</p>}
      {(data.entries.length > 0 || data.summary) && (
        <>
          {data.stale && (
            <p>
              {t(
                " 原文已变化，请核对旧总结。 ",
                " The original changed. Review the previous summary. ",
              )}
            </p>
          )}
          <textarea
            ref={input}
            aria-label={t("AI 总结", "AI summary")}
            placeholder={t(
              "在这里预览、编辑或粘贴 Markdown 总结",
              "Preview, edit, or paste your Markdown summary",
            )}
            disabled={busy || disabled}
            value={text}
            onChange={(e) => {
              set(e.target.value);
              msg("");
              onEdit?.();
            }}
          />
          <button
            className="actionFill"
            disabled={disabled || busy || saved || !text.trim()}
            onClick={() =>
              void commit({ ...data, summary: text, stale: false })
            }
          >
            <ActionIcon kind="save" />
            {t(" 保存总结 ", " Save summary ")}
          </button>
          {saved ? (
            <p role="status" className="summarySaved">
              {t(" ✓ AI 总结已保存 ", " ✓ AI summary saved ")}
            </p>
          ) : saveFailed ? (
            <p role="alert">
              {t(
                "总结保存失败，内容仍在输入框中。请检查存储空间或其他页面的修改。",
                "The summary was not saved. Your text is still in the box. Check storage space or changes in other tabs.",
              )}
            </p>
          ) : text !== data.summary ? (
            <p role="status">
              {t(" AI 总结尚未保存 ", " AI summary not saved ")}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
function AIHead({ description }: { description?: string }) {
  return (
    <div className="aiHead">
      <i />
      <div>
        <h3>{t(" AI 今日总结 ", " Daily AI summary ")}</h3>
        <p>
          {description ||
            t(
              "连接模型后，一键提炼要点和心情",
              "Connect an AI model to summarize your entry",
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
        {t(" AI 总结 ", " AI summary ")}
      </Link>
    </section>
  );
}
