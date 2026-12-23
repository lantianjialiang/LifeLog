import { seal, unseal } from "../infra/ai/credentials";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type Config,
  endpoint,
  defaultPrompt,
  dailyPrompt,
  previousMonthPrompt,
  monthPrompt,
  yearPrompt,
  allPrompt,
  request,
  failure,
} from "../infra/ai/local";
const storage = "lifelog-ai-settings";
const saved = JSON.parse(localStorage.getItem(storage) ?? "{}");
function savedCloudBase() {
  if (saved.remote !== true) return "";
  try {
    endpoint(saved.base);
    return saved.base;
  } catch {
    return "";
  }
}
const cloudBase = savedCloudBase();
export let config: Config = {
  base: cloudBase,
  model: cloudBase ? (saved.model ?? "") : "",
  prompt: dailyPrompt(saved.prompt),
  monthPrompt:
    saved.monthPrompt === previousMonthPrompt
      ? monthPrompt
      : (saved.monthPrompt ?? monthPrompt),
  yearPrompt: saved.yearPrompt ?? yearPrompt,
  allPrompt: saved.allPrompt ?? allPrompt,
  key: "",
};
let tested = "";
export async function restoreKey() {
  if (!config.base || !saved.secret) return;
  try {
    config.key = await unseal(config.base, saved.secret);
  } catch {
    tested = "无法读取已保存的 API Key，请重新输入并保存。";
  }
}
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
export function useConfig() {
  return useSyncExternalStore(subscribe, () => config);
}
export function restoreCloud(cloud: Omit<Config, "key">) {
  endpoint(cloud.base);
  const current = JSON.parse(localStorage.getItem(storage) ?? "{}");
  const same = current.base === cloud.base && config.base === cloud.base;
  const { base, model } = cloud;
  const prompts = {
    prompt: dailyPrompt(cloud.prompt),
    monthPrompt:
      cloud.monthPrompt === previousMonthPrompt
        ? monthPrompt
        : (cloud.monthPrompt ?? config.monthPrompt),
    yearPrompt: cloud.yearPrompt ?? config.yearPrompt,
    allPrompt: cloud.allPrompt ?? config.allPrompt,
  };
  localStorage.setItem(
    storage,
    JSON.stringify({
      base,
      model,
      ...prompts,
      remote: true,
      secret: same ? current.secret : undefined,
    }),
  );
  config = { base, model, ...prompts, key: same ? config.key : "" };
  setConnection("");
}
export function useConnection() {
  return useSyncExternalStore(subscribe, connection);
}
export function Model() {
  const ownConfig = useRef(config);
  const [models, list] = useState<string[]>([]);
  const [form, set] = useState(config);
  const [info, msg] = useState("");
  const status = useConnection();
  const [busy, lock] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  useEffect(
    () =>
      subscribe(() => {
        if (ownConfig.current === config) return;
        ctrl.current?.abort();
        ownConfig.current = config;
        set(config);
        list([]);
        msg("");
      }),
    [],
  );
  function update(part: Partial<Config>) {
    set({ ...form, ...part });
    msg("修改尚未保存");
  }
  async function save(validateOnly = false) {
    try {
      const next = {
        ...form,
        model: form.model.trim(),
        base: form.base.trim(),
        key: form.key.trim(),
      };
      endpoint(next.base);
      if (!next.model || !next.prompt.trim())
        throw Error("请填写模型名称和提示词。");
      if (validateOnly) return next;
      const { base, model, prompt, monthPrompt, yearPrompt, allPrompt } = next;
      lock(true);
      const currentConfig = config;
      const secret = next.key ? await seal(base, next.key) : undefined;
      if (currentConfig !== config) return;
      localStorage.setItem(
        storage,
        JSON.stringify({
          base,
          model,
          prompt,
          monthPrompt,
          yearPrompt,
          allPrompt,
          remote: true,
          secret,
        }),
      );
      if (
        next.base !== config.base ||
        next.model !== config.model ||
        next.key !== config.key
      )
        tested = "";
      ownConfig.current = next;
      config = next;
      setConnection(tested);
      set(next);
      msg("已保存 · " + connection());
      return next;
    } catch (e) {
      msg(
        e instanceof DOMException
          ? "无法保存配置，请检查浏览器存储权限和可用空间。"
          : e instanceof Error
            ? e.message
            : "无法保存设置。",
      );
    } finally {
      if (!validateOnly) lock(false);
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
        const url = endpoint(form.base).replace(/chat\/completions$/, "models");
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
    const next = await save(true);
    if (!next) return;
    const c = new AbortController();
    ctrl.current = c;
    lock(true);
    msg("正在连接…");

    const timer = setTimeout(() => c.abort("timeout"), 30000);
    try {
      await request(next, c.signal);
      if (!c.signal.aborted && (await save())) {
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

  return (
    <section className="model">
      <h2>云端 AI 模型</h2>
      <fieldset disabled={busy}>
        <p>
          生成总结时，日记会发送给所选服务。请使用可信的 HTTPS 地址和受限密钥。
        </p>
        <label>
          模型
          <input
            aria-label="模型名称"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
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
        <details>
          <summary>高级设置：接口地址、总结提示词</summary>
          <label>
            API Base URL
            <input
              type="url"
              value={form.base}
              onChange={(e) => {
                list([]);
                update({ base: e.target.value, key: "" });
              }}
              placeholder="https://api.example.com/v1"
            />
          </label>
          <label>
            API Key
            <input
              autoComplete="off"
              type="password"
              value={form.key}
              onChange={(e) => update({ key: e.target.value })}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="保存后在此设备记住"
            />
          </label>
          <label>
            日记整理 · 系统提示词
            <textarea
              aria-label="系统提示词"
              value={form.prompt}
              onChange={(e) => update({ prompt: e.target.value })}
            />
          </label>
          <button onClick={() => update({ prompt: defaultPrompt })}>
            恢复默认提示词
          </button>
          {(["monthPrompt", "yearPrompt", "allPrompt"] as const).map((k, i) => (
            <div key={k}>
              <label>
                {["月", "年", "全部"][i]}总结提示词
                <textarea
                  value={form[k] ?? { monthPrompt, yearPrompt, allPrompt }[k]}
                  onChange={(e) => update({ [k]: e.target.value })}
                />
              </label>
              <button
                onClick={() =>
                  update({ [k]: { monthPrompt, yearPrompt, allPrompt }[k] })
                }
              >
                恢复默认{["月", "年", "全部"][i]}总结提示词
              </button>
            </div>
          ))}
        </details>
        <p>
          测试只发「请只回复 OK」，可能产生少量费用。
          密钥在此浏览器加密保存，请仅在私人设备使用。清空密钥并保存可移除。
        </p>
        <button onClick={() => save()}>保存配置</button>
        <button className="primary" onClick={() => void test()}>
          测试连接并保存
        </button>
      </fieldset>
      {busy && <button onClick={() => ctrl.current?.abort()}>取消测试</button>}
      {(info || config.model) && (
        <p className="connection" role="status">
          {info || status}
        </p>
      )}
    </section>
  );
}
