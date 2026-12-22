import { useEffect, useRef, useState } from "react";
import { endpoint, summarize } from "../infra/ai/local";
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
  const [text, set] = useState(data.summary);
  const [base, address] = useState(
    localStorage.getItem("model-url") ?? "http://127.0.0.1:11434/v1",
  );
  const [model, choose] = useState(localStorage.getItem("model-name") ?? "");
  const [info, msg] = useState("");
  const [busy, lock] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function generate() {
    let url;
    try {
      url = endpoint(base);
    } catch {
      msg("仅接受 localhost 或 127.0.0.1 的 /v1 地址。");
      return;
    }
    if (
      !confirm(
        "将 " +
          data.day +
          " 的 " +
          data.entries.length +
          " 条已保存原文发送到本机 " +
          url +
          "，由 " +
          model +
          " 总结。新结果会替换预览框内容，继续吗？",
      )
    )
      return;
    lock(true);
    msg("正在生成…");
    const c = new AbortController();
    controller.current = c;
    const timer = setTimeout(() => c.abort("timeout"), 90000);
    try {
      localStorage.setItem("model-url", base);
      localStorage.setItem("model-name", model);
      const result = await summarize(
        base,
        model,
        data.entries.map((e) => e.text),
        c.signal,
      );
      if (!c.signal.aborted) {
        set(result);
        msg("请检查预览并手动保存。");
      }
    } catch (error) {
      msg(
        c.signal.aborted
          ? c.signal.reason === "timeout"
            ? "生成超时"
            : "已取消"
          : (error instanceof Error && /^HTTP \d+$/.test(error.message)
              ? error.message + " "
              : "") +
              "生成失败，请检查本机模型、跨域许可或响应格式。原文未变。",
      );
    } finally {
      clearTimeout(timer);
      lock(false);
    }
  }
  return (
    <section>
      <h2>AI 总结</h2>
      {data.stale && <p>原文已变化，请核对旧总结。</p>}
      <textarea
        aria-label="AI 总结"
        placeholder="粘贴已有总结，或使用下方的本机模型生成"
        disabled={busy || disabled}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <button
        className="primary"
        disabled={disabled || busy || !text.trim()}
        onClick={() => void commit({ ...data, summary: text, stale: false })}
      >
        保存总结
      </button>
      <details>
        <summary>使用本机模型</summary>
        <p>
          需要本机运行兼容 Chat Completions
          的服务。确认后仅发送当天已保存的原文。
        </p>
        <label>
          本机地址
          <input
            type="url"
            value={base}
            onChange={(e) => address(e.target.value)}
          />
        </label>
        <label>
          模型名称{" "}
          <input value={model} onChange={(e) => choose(e.target.value)} />
        </label>
        {busy ? (
          <button onClick={() => controller.current?.abort()}>取消生成</button>
        ) : (
          <button
            disabled={disabled || !model.trim() || !data.entries.length}
            onClick={() => void generate()}
          >
            生成预览
          </button>
        )}
        <p role="status">{info}</p>
      </details>
    </section>
  );
}
