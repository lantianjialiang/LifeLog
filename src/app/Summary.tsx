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
    msg("正在整理日记…");
    const c = new AbortController();
    controller.current = c;
    const timer = setTimeout(() => c.abort("timeout"), 90000);
    try {
      const result = await request(config, c.signal, {
        day: data.day,
        entries: data.entries.map((e) => e.text),
      });
      setConnection("连接成功 · " + new Date().toLocaleTimeString("zh-CN"));
      set(result);
      msg("请核对预览，确认后保存总结。");
    } catch (error) {
      if (!c.signal.aborted || c.signal.reason === "timeout")
        setConnection("请检查连接");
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
        <Link className="btn soft" to="/settings">
          连接 AI 模型
        </Link>
      ) : busy ? (
        <button onClick={() => controller.current?.abort()}>取消生成</button>
      ) : (
        <button
          className="soft"
          disabled={disabled || !data.entries.length}
          onClick={() => void generate()}
        >
          生成每日摘要
        </button>
      )}
      {info && <p role="status">{info}</p>}
      {(data.entries.length > 0 || data.summary) && (
        <>
          {data.stale && <p>原文已变化，请核对旧总结。</p>}
          <textarea
            ref={input}
            aria-label="AI 总结"
            placeholder="在这里预览、编辑或粘贴 Markdown 总结"
            disabled={busy || disabled}
            value={text}
            onChange={(e) => {
              set(e.target.value);
              msg("");
              onEdit?.();
            }}
          />
          <button
            disabled={disabled || busy || saved || !text.trim()}
            onClick={() =>
              void commit({ ...data, summary: text, stale: false })
            }
          >
            保存总结
          </button>
          {saved ? (
            <p role="status" className="summarySaved">
              ✓ AI 总结已保存
            </p>
          ) : saveFailed ? (
            <p role="alert">
              总结保存失败，内容仍在输入框中。请检查存储空间或其他页面的修改。
            </p>
          ) : text !== data.summary ? (
            <p role="status">AI 总结尚未保存</p>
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
        <h3>AI 今日总结</h3>
        <p>{description || "连接模型后，一键提炼要点和心情"}</p>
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
      <Link className="btn soft" to={config.model ? to : "/settings"}>
        {config.model ? "查看日记" : "连接 AI 模型"}
      </Link>
    </section>
  );
}
