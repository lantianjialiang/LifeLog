import { ActionIcon } from "./ActionIcon";
import { t, locale } from "./language";
import { seal, unseal } from "../infra/ai/credentials";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type Config,
  endpoint,
  defaultPrompt,
  dailyPrompt,
  previousMonthPrompt,
  previousWeekPrompt,
  weekPrompt,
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
  weekPrompt:
    saved.weekPrompt === previousWeekPrompt
      ? weekPrompt
      : (saved.weekPrompt ?? weekPrompt),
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
    tested = t(
      "无法读取已保存的 API Key，请重新输入并保存。",
      "Could not read the saved API key. Enter it again and save.",
    );
  }
}
export function connection() {
  return !config.model
    ? t("尚未配置模型", "No model configured")
    : tested || t("尚未测试连接", "Connection untested");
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
    weekPrompt:
      cloud.weekPrompt === previousWeekPrompt
        ? weekPrompt
        : (cloud.weekPrompt ?? config.weekPrompt),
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
    msg(t("修改尚未保存", "Unsaved changes"));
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
        throw Error(
          t("请填写模型名称和提示词。", "Enter a model name and prompt."),
        );
      if (validateOnly) return next;
      const {
        base,
        model,
        prompt,
        weekPrompt,
        monthPrompt,
        yearPrompt,
        allPrompt,
      } = next;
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
          weekPrompt,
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
      msg(t("已保存 · ", "Saved · ") + connection());
      return next;
    } catch (e) {
      msg(
        e instanceof DOMException
          ? t(
              "无法保存配置，请检查浏览器存储权限和可用空间。",
              "Could not save the configuration. Check browser storage permissions and free space.",
            )
          : e instanceof Error
            ? e.message
            : t("无法保存设置。", "Could not save the settings."),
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
      msg(t("正在读取模型列表…", "Loading models…"));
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
        msg(
          t(
            "请选择模型，再测试连接并保存。",
            "Choose a model, then test the connection and save.",
          ),
        );
      } catch {
        msg(
          t(
            "无法读取模型列表，请检查服务地址或手动输入模型名称。",
            "Could not load the model list. Check the endpoint or type a model name manually.",
          ),
        );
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
    msg(t("正在连接…", "Connecting…"));

    const timer = setTimeout(() => c.abort("timeout"), 30000);
    try {
      await request(next, c.signal);
      if (!c.signal.aborted && (await save())) {
        const label =
          t("连接成功 · ", "Connected · ") +
          new Date().toLocaleTimeString(locale());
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
      <h2>
        <ActionIcon kind="ai" />
        {t(" 云端 AI 模型 ", " Cloud AI model ")}
      </h2>
      <fieldset disabled={busy}>
        <p>
          {t(
            " 生成总结时，日记会发送给所选服务。请使用可信的 HTTPS 地址和受限密钥。 ",
            " AI features send the selected diary material to your provider. Use a trusted HTTPS endpoint and a restricted key. ",
          )}
        </p>
        <label>
          {t(" 模型 ", " Model ")}
          <input
            aria-label={t("模型名称", "Model name")}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            list="models"
            value={form.model}
            onChange={(e) => update({ model: e.target.value })}
            placeholder={t(
              "连接后从列表中选择",
              "Choose from the list after connecting",
            )}
          />
        </label>
        <datalist id="models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <details>
          <summary>
            {t(
              " 高级设置：接口地址、总结提示词 ",
              " Advanced settings · endpoint and prompts ",
            )}
          </summary>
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
              placeholder={t("保存后在此设备记住", "Saved on this device")}
            />
          </label>
          <label>
            {t(" 日记整理 · 系统提示词 ", " Daily draft system prompt ")}
            <textarea
              aria-label={t("系统提示词", "System prompt")}
              value={form.prompt}
              onChange={(e) => update({ prompt: e.target.value })}
            />
          </label>
          <button onClick={() => update({ prompt: defaultPrompt })}>
            <ActionIcon kind="restore" />
            {t(" 恢复默认提示词 ", " Reset default prompt ")}
          </button>
          {(
            ["weekPrompt", "monthPrompt", "yearPrompt", "allPrompt"] as const
          ).map((k, i) => (
            <div className="promptGroup" key={k}>
              <label>
                {
                  [
                    t("周", "Weekly"),
                    t("月", "Monthly"),
                    t("年", "Annual"),
                    t("全部", "All-time"),
                  ][i]
                }
                {t(" 总结提示词 ", " summary prompt ")}
                <textarea
                  value={
                    form[k] ??
                    { weekPrompt, monthPrompt, yearPrompt, allPrompt }[k]
                  }
                  onChange={(e) => update({ [k]: e.target.value })}
                />
              </label>
              <button
                onClick={() =>
                  update({
                    [k]: { weekPrompt, monthPrompt, yearPrompt, allPrompt }[k],
                  })
                }
              >
                <ActionIcon kind="restore" />
                {t(" 恢复默认 ", " Reset default ")}
                {
                  [
                    t("周", "Weekly"),
                    t("月", "Monthly"),
                    t("年", "Annual"),
                    t("全部", "All-time"),
                  ][i]
                }
                {t(" 总结提示词 ", " summary prompt ")}
              </button>
            </div>
          ))}
        </details>
        <p>
          {t(
            "测试只发「请只回复 OK」，可能产生少量费用。密钥在此浏览器加密保存，请仅在私人设备使用。清空密钥并保存可移除。",
            "The connection test sends a short message and may incur a small charge. The encrypted key is stored in this browser. Clear the field and save to remove it.",
          )}
        </p>
        <button className="soft" onClick={() => save()}>
          <ActionIcon kind="save" />
          {t(" 保存配置 ", " Save configuration ")}
        </button>
        <button className="primary actionFill" onClick={() => void test()}>
          <ActionIcon kind="connect" />
          {t(" 测试连接并保存 ", " Test connection and save ")}
        </button>
      </fieldset>
      {busy && (
        <button onClick={() => ctrl.current?.abort()}>
          <ActionIcon kind="cancel" />
          {t(" 取消测试 ", " Cancel test ")}
        </button>
      )}
      {(info || config.model) && (
        <p className="connection" role="status">
          {info || status}
        </p>
      )}
    </section>
  );
}
