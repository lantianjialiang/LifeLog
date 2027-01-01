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
const profileIds = ["domestic", "overseas"] as const;
type ProfileId = (typeof profileIds)[number];
type Connection = Pick<Config, "base" | "model" | "key">;
type Prompts = Omit<Config, keyof Connection>;
type SavedProfile = Partial<Omit<Connection, "key">> & {
  secret?: Awaited<ReturnType<typeof seal>>;
};
type SavedSettings = Partial<Prompts> &
  SavedProfile & {
    remote?: boolean;
    active?: ProfileId;
    profiles?: Partial<Record<ProfileId, SavedProfile>>;
  };

function profileName(id: ProfileId) {
  return id === "domestic"
    ? t("国内模型", "Domestic model")
    : t("海外模型", "Overseas model");
}

function readSettings(): SavedSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storage) ?? "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

const saved = readSettings();
let active: ProfileId = saved.active === "overseas" ? "overseas" : "domestic";
let prompts = readPrompts(saved);
let profiles = {
  domestic: readProfile(
    saved.profiles?.domestic ?? (saved.remote === true ? saved : {}),
  ),
  overseas: readProfile(saved.profiles?.overseas ?? {}),
};
const tested: Record<ProfileId, string> = { domestic: "", overseas: "" };

function readProfile(value: SavedProfile) {
  const { base = "", model = "", secret } = value;
  try {
    endpoint(base);
    return {
      base,
      model: typeof model === "string" ? model : "",
      key: "",
      secret,
      ready: !secret,
    };
  } catch {
    return { base: "", model: "", key: "", secret: undefined, ready: true };
  }
}

function readPrompts(value: Partial<Prompts>, previous?: Prompts): Prompts {
  return {
    prompt: dailyPrompt(value.prompt),
    weekPrompt:
      value.weekPrompt === previousWeekPrompt
        ? weekPrompt
        : (value.weekPrompt ?? previous?.weekPrompt ?? weekPrompt),
    monthPrompt:
      value.monthPrompt === previousMonthPrompt
        ? monthPrompt
        : (value.monthPrompt ?? previous?.monthPrompt ?? monthPrompt),
    yearPrompt: value.yearPrompt ?? previous?.yearPrompt ?? yearPrompt,
    allPrompt: value.allPrompt ?? previous?.allPrompt ?? allPrompt,
  };
}

function profileFields(id: ProfileId): Connection {
  const { base, model, key } = profiles[id];
  return { base, model, key };
}

function profileConfig(id: ProfileId): Config {
  return { ...profileFields(id), ...prompts };
}

function profileDrafts() {
  return {
    domestic: profileFields("domestic"),
    overseas: profileFields("overseas"),
  };
}

export let config = profileConfig(active);

function sameConnection(one: Connection, two: Connection) {
  return (
    one.base === two.base && one.model === two.model && one.key === two.key
  );
}

function otherProfile(id: ProfileId): ProfileId {
  return id === "domestic" ? "overseas" : "domestic";
}

export function alternateModel(current: Config): Config | undefined {
  if (!current.base || !sameConnection(current, config)) return;
  const { base, model, key, ready } = profiles[otherProfile(active)];
  if (!base || !model.trim() || !ready) return;
  if (
    model === current.model &&
    key === current.key &&
    endpoint(base) === endpoint(current.base)
  )
    return;
  return { ...current, base, model, key };
}

export async function restoreKey() {
  await Promise.all(
    profileIds.map(async (id) => {
      const profile = profiles[id];
      if (!profile.secret) return;
      try {
        profile.key = await unseal(profile.base, profile.secret);
        profile.ready = true;
      } catch {
        tested[id] = t(
          "无法读取已保存的 API Key，请重新输入并保存。",
          "Could not read the saved API key. Enter it again and save.",
        );
      }
    }),
  );
  config = profileConfig(active);
  notify();
}

function profileConnection(id: ProfileId) {
  return !profiles[id].model
    ? t("尚未配置模型", "No model configured")
    : tested[id] || t("尚未测试连接", "Connection untested");
}
export function connection() {
  return profileConnection(active);
}
const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}
export function setConnection(value: string) {
  tested[active] = value;
  notify();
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

function persist(
  nextProfiles: typeof profiles,
  nextPrompts: Prompts,
  nextActive: ProfileId,
) {
  const { domestic, overseas } = nextProfiles;
  const savedProfile = ({ base, model, secret }: SavedProfile) => ({
    base,
    model,
    secret,
  });
  localStorage.setItem(
    storage,
    JSON.stringify({
      active: nextActive,
      profiles: {
        domestic: savedProfile(domestic),
        overseas: savedProfile(overseas),
      },
      ...nextPrompts,
    }),
  );
  profiles = nextProfiles;
  prompts = nextPrompts;
  active = nextActive;
  config = profileConfig(active);
}

export function restoreCloud(cloud: Omit<Config, "key">) {
  endpoint(cloud.base);
  const current = profiles[active];
  const { base, model } = cloud;
  const profile =
    current.base === base
      ? { ...current, model }
      : { base, model, key: "", secret: undefined, ready: true };
  persist(
    { ...profiles, [active]: profile },
    readPrompts(cloud, prompts),
    active,
  );
  if (profile.ready) setConnection("");
  else notify();
}
export function useConnection() {
  return useSyncExternalStore(subscribe, connection);
}
export function Model() {
  const ownConfig = useRef(config);
  const [models, list] = useState<string[]>([]);
  const [editing, edit] = useState(active);
  const [drafts, setDrafts] = useState(profileDrafts);
  const [draftPrompts, setDraftPrompts] = useState(prompts);
  const form = { ...drafts[editing], ...draftPrompts };
  const [info, msg] = useState("");
  const status = useSyncExternalStore(subscribe, () =>
    profileConnection(editing),
  );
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
        edit(active);
        setDrafts(profileDrafts());
        setDraftPrompts(prompts);
        list([]);
        msg("");
      }),
    [],
  );
  function switchProfile(id: ProfileId) {
    if (id === editing) return;
    edit(id);
    list([]);
    msg(
      !sameConnection(drafts[id], profiles[id]) || draftPrompts !== prompts
        ? t("修改尚未保存", "Unsaved changes")
        : "",
    );
  }
  function update(part: Partial<Connection>) {
    setDrafts({ ...drafts, [editing]: { ...drafts[editing], ...part } });
    msg(t("修改尚未保存", "Unsaved changes"));
  }
  function updatePrompt(value: string) {
    setDraftPrompts({ ...draftPrompts, [promptKey]: value });
    msg(t("修改尚未保存", "Unsaved changes"));
  }
  async function save(mode: "save" | "validate" | "default" = "save") {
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
      if (mode === "validate") return next;
      const { base, model, key } = next;
      lock("save");
      const currentConfig = config;
      const currentProfile = profiles[editing];
      const secret = key ? await seal(base, key) : undefined;
      if (currentConfig !== config || ctrl.current?.signal.aborted) return;
      persist(
        { ...profiles, [editing]: { base, model, key, secret, ready: true } },
        draftPrompts,
        mode === "default" ? editing : active,
      );
      if (!sameConnection(next, currentProfile) || !currentProfile.ready)
        tested[editing] = "";
      ownConfig.current = config;
      notify();
      setDrafts({ ...drafts, [editing]: { base, model, key } });
      msg(
        mode === "default"
          ? t("已设为默认模型", "Set as default model")
          : t("已保存 · ", "Saved · ") + profileConnection(editing),
      );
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
      if (mode !== "validate") lock(null);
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
    const next = await save("validate");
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
        tested[editing] = label;
        notify();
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
        <div
          className="modelProfiles"
          role="group"
          aria-label={t("选择要编辑的模型", "Choose a model to edit")}
        >
          {profileIds.map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={editing === id}
              onClick={() => switchProfile(id)}
            >
              {profileName(id)}
              {active === id && <small>{t("默认", "Default")}</small>}
            </button>
          ))}
        </div>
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
            <p>
              {t(
                "生成总结时，所选日记内容会发送给模型服务。",
                "Generating a summary sends the selected diary material to your model provider.",
              )}
            </p>
            <details>
              <summary>{t("数据与密钥", "Data and credentials")}</summary>
              <p>
                {t(
                  "请使用可信的 HTTPS 地址和受限密钥。测试只发「请只回复 OK」，可能产生少量费用。密钥在此浏览器加密保存，请仅在私人设备使用。清空密钥并保存可移除。",
                  "Use a trusted HTTPS endpoint and restricted key. The connection test sends a short message and may incur a small charge. This browser stores the encrypted key. Use a private device. Clear the field and save to remove it.",
                )}
              </p>
              <p>
                {t(
                  "默认模型生成失败时，可以确认用另一模型重试。确认仅适用于本次生成。",
                  "If the default model fails, you can confirm a retry with the other model. Confirmation applies only to the current generation.",
                )}
              </p>
            </details>
          </div>
        </div>
        <details className="modelPrompts">
          <summary>
            <span>{t("提示词", "Prompts")}</span>
            <small>{t("两个模型共用", "Shared by both models")}</small>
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
                onChange={(e) => updatePrompt(e.target.value)}
              />
            </label>
            <button
              type="button"
              onClick={() => updatePrompt(activePrompt.value)}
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
          {editing !== active && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("default")}
            >
              {t("保存并设为默认", "Save and set as default")}
            </button>
          )}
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
