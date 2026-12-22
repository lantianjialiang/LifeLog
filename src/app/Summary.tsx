import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { config, useConnection, setConnection } from "./Model";
import { endpoint, request, failure } from "../infra/ai/local";
import type { Content } from "../infra/db/local";
export function Summary({
  data,
  disabled,
  commit,
}: {
  data: Content;
  disabled: boolean;
  commit: (p: Content) => Promise<void>;
}) {
  const status = useConnection();
  const [text, set] = useState(data.summary);
  const [info, msg] = useState("");
  const [busy, lock] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function generate() {
    const url = endpoint(config.base, config.remote);
    if (
      !confirm(
        "将 " +
          data.day +
          " 的 " +
          data.entries.length +
          " 条已保存原文及提示词发送到 " +
          url +
          "，由 " +
          config.model +
          " 整理。新结果会替换预览框内容，继续吗？",
      )
    )
      return;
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
    <section>
      <h2>每日摘要</h2>
      <div className="bar">
        <p>
          {config.model} {status}
        </p>
        <Link className="inline" to="/settings">
          配置模型
        </Link>
      </div>
      {data.stale && <p>原文已变化，请核对旧总结。</p>}
      <textarea
        aria-label="AI 总结"
        placeholder="在这里预览、编辑或粘贴 Markdown 总结"
        disabled={busy || disabled}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <div className="bar">
        {busy ? (
          <button onClick={() => controller.current?.abort()}>取消生成</button>
        ) : (
          <button
            className="primary"
            disabled={disabled || !config.model || !data.entries.length}
            onClick={() => void generate()}
          >
            生成每日摘要
          </button>
        )}
        <button
          disabled={disabled || busy || !text.trim()}
          onClick={() => void commit({ ...data, summary: text, stale: false })}
        >
          保存总结
        </button>
      </div>
      <p role="status">{info}</p>
    </section>
  );
}
