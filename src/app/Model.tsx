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
  const [models, list] = useState<string[]>([]);
  const [form, set] = useState(config);
  const [info, msg] = useState(config.model ? connection() : "");
  const [busy, lock] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  function update(part: Partial<Config>) {
    set({ ...form, ...part });
    msg("修改尚未保存");
  }
  function save(validateOnly = false) {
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
      if (validateOnly) return next;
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
    if (!form.model.trim()) {
      const c = new AbortController();
      ctrl.current = c;
      lock(true);
      msg("正在读取模型列表…");
      const timer = setTimeout(() => c.abort("timeout"), 30000);
      try {
        const url = endpoint(form.base, form.remote).replace(
          /chat\/completions$/,
          "models",
        );
        const res = await fetch(url, {
          headers: form.key ? { Authorization: "Bearer " + form.key } : {},
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          redirect: "error",
          signal: c.signal,
        });
        if (!res.ok) throw Error();
        const body = await res.json();
        const names = body.data
          .map((x: { id: string }) => x.id)
          .filter((name: unknown) => typeof name === "string");
        if (!names.length) throw Error();
        list(names);
        msg("请选择模型，再测试连接并保存。");
      } catch {
        msg("无法读取模型列表，请检查服务地址或手动输入模型名称。");
      } finally {
        clearTimeout(timer);
        lock(false);
      }
      return;
    }
    const next = save(true);
    if (!next) return;
    const c = new AbortController();
    ctrl.current = c;
    lock(true);
    msg("正在连接…");

    const timer = setTimeout(() => c.abort("timeout"), 30000);
    try {
      await request(next, c.signal);
      if (!c.signal.aborted && save()) {
        const label = "连接成功 · " + new Date().toLocaleTimeString("zh-CN");
        setConnection(label);
        msg(label);
      }
    } catch (e) {
      msg(failure(e, c.signal));
    } finally {
      clearTimeout(timer);
      lock(false);
    }
  }

  function mode(remote: boolean) {
    if (form.remote === remote) return;
    list([]);
    update({ remote, base: remote ? "" : loopback, key: "", model: "" });
  }
  return (
    <section className="model">
      <h2>AI 模型</h2>
      <fieldset disabled={busy}>
        <div className="switch">
          {["本机模型", "云端服务"].map((name, i) => (
            <button
              key={name}
              aria-pressed={form.remote === !!i}
              onClick={() => mode(!!i)}
            >
              {name}
            </button>
          ))}
        </div>
        <p>
          {form.remote
            ? "日记会发送给所选服务，请使用可信的 HTTPS 地址和受限密钥。"
            : "使用本机的 Ollama，日记内容不会发到外部服务器。"}
        </p>
        <label>
          模型
          <input
            aria-label="模型名称"
            list="models"
            value={form.model}
            onChange={(e) => update({ model: e.target.value })}
            placeholder="连接后从列表中选择"
          />
        </label>
        <datalist id="models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <details open={form.remote || undefined}>
          <summary>高级设置：接口地址、总结提示词 ›</summary>
          <label>
            API Base URL
            <input
              type="url"
              value={form.base}
              onChange={(e) => {
                list([]);
                update({ base: e.target.value, key: "" });
              }}
              placeholder={
                form.remote ? "https://api.example.com/v1" : loopback
              }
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
            每日摘要 · 系统提示词
            <textarea
              aria-label="系统提示词"
              value={form.prompt}
              onChange={(e) => update({ prompt: e.target.value })}
            />
          </label>
          <button onClick={() => update({ prompt: defaultPrompt })}>
            恢复默认提示词
          </button>
          <p>测试只发「请只回复 OK」，可能产生少量费用。密钥仅本次页面有效。</p>
          <button onClick={() => save()}>保存配置</button>
        </details>
        <button className="primary" onClick={() => void test()}>
          测试连接并保存
        </button>
      </fieldset>
      {busy && <button onClick={() => ctrl.current?.abort()}>取消测试</button>}
      {info && (
        <p className="connection" role="status">
          {info}
        </p>
      )}
    </section>
  );
}
