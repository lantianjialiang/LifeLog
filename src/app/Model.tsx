import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type Config,
  endpoint,
  loopback,
  defaultPrompt,
  request,
  failure,
} from "../infra/ai/local";
const storage = "lifelog-ai-settings";
const saved = JSON.parse(localStorage.getItem(storage) ?? "{}");
export let config: Config = {
  base: saved.base ?? localStorage.getItem("model-url") ?? loopback,
  model: saved.model ?? localStorage.getItem("model-name") ?? "",
  prompt: saved.prompt ?? defaultPrompt,
  remote: saved.remote === true,
  key: "",
};
let tested = "";
export function connection() {
  return !config.model ? "尚未配置模型" : tested || "尚未测试连接";
}
const listeners = new Set<() => void>();
export function setConnection(value: string) {
  tested = value;
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useConnection() {
  return useSyncExternalStore(subscribe, connection);
}
export function Model() {
  const [form, set] = useState(config);
  const [info, msg] = useState(connection);
  const [busy, lock] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  function update(part: Partial<Config>) {
    set({ ...form, ...part });
    msg("修改尚未保存");
  }
  function save() {
    try {
      const next = {
        ...form,
        model: form.model.trim(),
        base: form.base.trim(),
        key: form.key.trim(),
      };
      endpoint(next.base, next.remote);
      if (!next.model || !next.prompt.trim())
        throw Error("请填写模型名称和提示词。");
      const { base, model, prompt, remote } = next;
      localStorage.setItem(
        storage,
        JSON.stringify({ base, model, prompt, remote }),
      );
      if (
        next.base !== config.base ||
        next.model !== config.model ||
        next.key !== config.key
      )
        tested = "";
      config = next;
      setConnection(tested);
      set(next);
      msg("已保存 · " + connection());
      return next;
    } catch (e) {
      msg(e instanceof Error ? e.message : "无法保存设置。");
    }
  }
  async function test() {
    const next = save();
    if (!next) return;
    const c = new AbortController();
    ctrl.current = c;
    lock(true);
    msg("正在连接…");
    setConnection("正在连接…");
    const timer = setTimeout(() => c.abort("timeout"), 30000);
    try {
      await request(next, c.signal);
      tested = "连接成功 · " + new Date().toLocaleTimeString("zh-CN");
    } catch (e) {
      tested = failure(e, c.signal);
    } finally {
      clearTimeout(timer);
      if (config === next) setConnection(tested);
      msg(tested);
      lock(false);
    }
  }
  return (
    <section className="model">
      <h2>AI 模型</h2>
      <fieldset disabled={busy}>
        <label className="check">
          <input
            type="checkbox"
            checked={form.remote}
            onChange={(e) =>
              update({
                remote: e.target.checked,
                base: e.target.checked ? "" : loopback,
                key: "",
                model: "",
              })
            }
          />
          允许使用外部 HTTPS 接口
        </label>
        {form.remote && (
          <p>
            生成时，所选日记会发送给外部服务。请使用受信任的地址与受限临时密钥。
          </p>
        )}
        <label>
          API Base URL
          <input
            type="url"
            value={form.base}
            onChange={(e) => update({ base: e.target.value, key: "" })}
            placeholder={form.remote ? "https://api.example.com/v1" : loopback}
          />
        </label>
        <label>
          API Key
          <input
            autoComplete="off"
            type="password"
            value={form.key}
            onChange={(e) => update({ key: e.target.value })}
            placeholder="可选，刷新后清除"
          />
        </label>
        <label>
          模型名称
          <input
            value={form.model}
            onChange={(e) => update({ model: e.target.value })}
            placeholder="输入服务提供的模型 ID"
          />
        </label>
        <details>
          <summary>每日摘要 · 系统提示词</summary>
          <textarea
            aria-label="系统提示词"
            value={form.prompt}
            onChange={(e) => update({ prompt: e.target.value })}
          />
          <button onClick={() => update({ prompt: defaultPrompt })}>
            恢复默认提示词
          </button>
        </details>
        <div className="bar">
          <button className="primary" onClick={save}>
            保存配置
          </button>
          <button onClick={() => void test()}>保存并测试连接</button>
        </div>
      </fieldset>
      {busy && <button onClick={() => ctrl.current?.abort()}>取消测试</button>}
      <p role="status">{info}</p>
      <p>
        测试只发「请只回复
        OK」，可能产生少量费用。密钥仅本次页面有效，修改地址会清空密钥。
      </p>
    </section>
  );
}
