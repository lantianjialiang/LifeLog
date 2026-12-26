import { ActionIcon } from "./ActionIcon";
import { t, locale } from "./language";
import { seal, unseal } from "../infra/ai/credentials";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import "./model.css";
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
const promptOptions = [
  {
    key: "prompt",
    short: ["日记", "Daily"],
    name: ["日记整理", "Daily draft"],
    value: defaultPrompt,
  },
  {
    key: "weekPrompt",
    short: ["周", "Week"],
    name: ["周总结", "Weekly summary"],
    value: weekPrompt,
  },
  {
    key: "monthPrompt",
    short: ["月", "Month"],
    name: ["月总结", "Monthly summary"],
    value: monthPrompt,
  },
  {
    key: "yearPrompt",
    short: ["年", "Year"],
    name: ["年总结", "Annual summary"],
    value: yearPrompt,
  },
  {
    key: "allPrompt",
    short: ["全部", "All"],
    name: ["全部总结", "All-time summary"],
    value: allPrompt,
  },
] as const;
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
  const [busy, lock] = useState<"save" | "models" | "test" | null>(null);
  const [promptKey, selectPrompt] =
    useState<(typeof promptOptions)[number]["key"]>("prompt");
  const activePrompt =
    promptOptions.find(({ key }) => key === promptKey) ?? promptOptions[0];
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
      lock("save");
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
      if (!validateOnly) lock(null);
    }
  }
  async function loadModels() {
    const c = new AbortController();
    ctrl.current = c;
    lock("models");
    msg(t("正在读取模型列表…", "Loading models…"));
    const timer = setTimeout(() => c.abort("timeout"), 30000);
    try {
      const url = endpoint(form.base.trim()).replace(
        /chat\/completions$/,
        "models",
      );
      const key = form.key.trim();
      const res = await fetch(url, {
        headers: key ? { Authorization: "Bearer " + key } : {},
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
      if (c.signal.aborted) return;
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
      ctrl.current = null;
      lock(null);
    }
  }
  async function test() {
    if (!form.model.trim()) {
      await loadModels();
      return;
    }
    const next = await save(true);
    if (!next) return;
    const c = new AbortController();
    ctrl.current = c;
    lock("test");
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
      ctrl.current = null;
      lock(null);
    }
  }

  return (
    <section className="model" aria-labelledby="model-title">
      <header className="modelHeader">
        <h2 id="model-title">
          <ActionIcon kind="ai" />
          {t("云端 AI 模型", "Cloud AI model")}
        </h2>
        <p>
          {t(
            "设置日记整理和回顾总结使用的模型。",
            "Choose the model used for diary drafts and review summaries.",
          )}
        </p>
      </header>
      <fieldset
        className="modelFields"
        disabled={busy !== null}
        aria-label={t("模型配置", "Model configuration")}
      >
        <div className="modelSection">
          <div className="modelCredentials">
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
          </div>
          <div className="modelPicker">
            <div className="modelNameRow">
              <label htmlFor="model-name">{t("模型名称", "Model name")}</label>
              <button type="button" onClick={() => void loadModels()}>
                {t("获取模型列表", "Load models")}
              </button>
            </div>
            <input
              id="model-name"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              list="models"
              value={form.model}
              onChange={(e) => update({ model: e.target.value })}
              placeholder={t(
                "输入或从列表中选择",
                "Enter a name or choose from the list",
              )}
            />
            <datalist id="models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
          <div className="modelPrivacy">
            <h4>{t("数据与密钥", "Data and credentials")}</h4>
            <p>
              {t(
                "生成总结时，日记会发送给所选服务。请使用可信的 HTTPS 地址和受限密钥。",
                "AI features send the selected diary material to your provider. Use a trusted HTTPS endpoint and a restricted key.",
              )}
            </p>
            <p>
              {t(
                "测试只发「请只回复 OK」，可能产生少量费用。密钥在此浏览器加密保存，请仅在私人设备使用。清空密钥并保存可移除。",
                "The connection test sends a short message and may incur a small charge. The encrypted key is stored in this browser. Use a private device. Clear the field and save to remove it.",
              )}
            </p>
          </div>
        </div>
        <details className="modelPrompts">
          <summary>
            <span>{t("提示词", "Prompts")}</span>
            <small>{t("日记整理与总结", "Diary drafts and summaries")}</small>
          </summary>
          <div className="modelPromptEditor">
            <div
              className="promptPurposes"
              role="group"
              aria-label={t("提示词用途", "Prompt purpose")}
            >
              {promptOptions.map(({ key, name, short }) => (
                <button
                  type="button"
                  key={key}
                  aria-label={t(name[0], name[1])}
                  aria-pressed={promptKey === key}
                  onClick={() => selectPrompt(key)}
                >
                  {t(short[0], short[1])}
                </button>
              ))}
            </div>
            <label>
              {promptKey === "prompt"
                ? t("系统提示词", "System prompt")
                : `${t(activePrompt.name[0], activePrompt.name[1])}${t("提示词", " prompt")}`}
              <textarea
                key={promptKey}
                value={form[promptKey] ?? activePrompt.value}
                onChange={(e) => update({ [promptKey]: e.target.value })}
              />
            </label>
            <button
              type="button"
              onClick={() => update({ [promptKey]: activePrompt.value })}
            >
              <ActionIcon kind="restore" />
              {t("恢复默认提示词", "Reset default prompt")}
            </button>
          </div>
        </details>
      </fieldset>
      <div className="modelFooter">
        <p className="connection" role="status">
          {info || status}
        </p>
        <div className="modelActions">
          {(busy === "models" || busy === "test") && (
            <button type="button" onClick={() => ctrl.current?.abort()}>
              <ActionIcon kind="cancel" />
              {t("取消测试", "Cancel test")}
            </button>
          )}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void save()}
          >
            <ActionIcon kind="save" />
            {t("保存配置", "Save configuration")}
          </button>
          <button
            className="primary"
            type="button"
            disabled={busy !== null}
            onClick={() => void test()}
          >
            <ActionIcon kind="connect" />
            {t("测试连接并保存", "Test connection and save")}
          </button>
        </div>
      </div>
    </section>
  );
}
