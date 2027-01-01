import { flushEditors } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { t, language, locale } from "./language";
import { useEffect, useState } from "react";
import { type backupDates, type Content } from "../infra/db/local";
import { collectBackup } from "../infra/export/snapshot";
import { latestSnapshot } from "../infra/export/snapshots";
import {
  autoBackupState,
  downloadBlob,
  subscribeAutoBackup,
} from "./autoBackup";
import {
  inspectImport,
  restore,
  type Preview,
  type Choice,
} from "../infra/db/restore";
import { stamp } from "../domain/dates";
import { useConfig, restoreCloud } from "./Model";
import { readProfile } from "./Profile";
import { theme, interfaceStyle } from "./theme";
import type { BackupVolume, CloudSettings } from "../infra/export/archive";
import type { BackupSettings } from "../infra/export/schema";
const DAY = 86400000;
type ExportBatch = {
  volumes: BackupVolume[];
  base: string;
  password: string;
  exported: number;
  month: string;
  next: number;
};
export function useBackup(
  dates: Awaited<ReturnType<typeof backupDates>> | null | undefined,
  restoreSettings: (value: BackupSettings) => void,
) {
  const config = useConfig();
  const [persistence, setPersistence] = useState<
    "" | "unsupported" | "granted" | "denied" | "unknown"
  >("");
  useEffect(() => {
    async function persist() {
      const storage = navigator.storage;
      if (!storage?.persist) return "unsupported" as const;
      if ((await storage.persisted?.()) || (await storage.persist()))
        return "granted" as const;
      return "denied" as const;
    }
    persist()
      .then(setPersistence)
      .catch(() => setPersistence("unknown"));
  }, []);
  const [now, tick] = useState(Date.now);
  const [busy, lock] = useState(false),
    [message, msg] = useState(""),
    [pending, ask] = useState(0);
  const [password, setPassword] = useState("");
  const [month, setMonth] = useState("");
  const [batch, setBatch] = useState<ExportBatch>();
  const oldest = dates?.first ?? 0;
  const last = Number(localStorage.getItem("backup-confirmed"));
  const first = Number(localStorage.getItem("backup-first"));
  useEffect(() => {
    if (oldest && !first) {
      localStorage.setItem(
        "backup-first",
        String(Math.min(Date.now(), oldest)),
      );
      tick(Date.now());
    }
    const refresh = () => tick(Date.now());
    const timer = setInterval(refresh, 60000);
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [oldest, first]);
  const age = Math.floor((now - (last || first || now)) / DAY);
  const due = age >= 7 && (dates?.last ?? 0) > last;
  const validMonth = !month || /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month);
  async function downloadVolume(current: ExportBatch) {
    const file = await current.volumes[current.next]!.pack(current.password);
    const number = current.next + 1;
    const count = current.volumes.length;
    const suffix = count === 1 ? "" : "-" + number + "-of-" + count;
    downloadBlob(file, current.base + suffix + ".zip");
    if (number < count) {
      setBatch({ ...current, next: number });
      return;
    }
    setBatch(undefined);
    if (!current.month) ask(current.exported);
    else
      msg(
        t(
          "请检查下载目录，确认已保存所选月份的全部 ZIP。",
          "Check your downloads and verify all ZIPs for the selected month were saved.",
        ),
      );
  }
  async function download(selectedMonth = "") {
    lock(true);
    msg("");
    ask(0);
    try {
      await flushEditors();
      const exported = Date.now();
      const payload = await collectBackup(selectedMonth || undefined);
      const { weeks, reviews, photos, drafts, trash } = payload.extras;
      const { planBackupVolumes } = await import("../infra/export/archive");
      const volumes = planBackupVolumes(
        selectedMonth
          ? payload
          : {
              ...payload,
              cloud: config.model ? config : undefined,
              extras: {
                ...payload.extras,
                settings: {
                  language: language(),
                  theme: theme(),
                  style: interfaceStyle(),
                  profile: readProfile(),
                },
              },
            },
      );
      if (!volumes.length) {
        msg(
          t(
            "所选月份没有可导出的内容。",
            "The selected month has no content to export.",
          ),
        );
        return;
      }
      const scope = selectedMonth || t("全部时间", "All dates");
      const count = volumes.length;
      const encryption = password
        ? t(
            "每个 ZIP 都使用同一密码。请记牢密码，忘记后无法恢复。",
            "Every ZIP uses the same password. Keep it safe so you can restore the backup.",
          )
        : t("请妥善保管明文 ZIP。", "Keep the unencrypted ZIPs safe.");
      if (
        !confirm(
          t(
            `${scope}将导出为 ${count} 个 ZIP，包含 ${payload.records.length} 天的日记、${weeks.length} 篇周记、${reviews.length} 份回顾总结、${drafts?.length ?? 0} 份草稿、${trash?.length ?? 0} 条最近删除和 ${photos?.length ?? 0} 张照片。` +
              (selectedMonth
                ? ""
                : "也包含个人资料和界面设置。" +
                  (config.model
                    ? "包含已保存的模型配置，不含 API Key。"
                    : "")) +
              encryption +
              "继续吗？",
            `${scope} · ${count} ZIP(s) with ${payload.records.length} diary days, ${weeks.length} weekly journals, ${reviews.length} reviews, ${drafts?.length ?? 0} drafts, ${trash?.length ?? 0} recently deleted entries and ${photos?.length ?? 0} photos. ` +
              (selectedMonth
                ? ""
                : "Profile and preferences are included. " +
                  (config.model
                    ? "Saved model settings are included. API keys are excluded. "
                    : "")) +
              encryption +
              " Continue?",
          ),
        )
      )
        return;
      const current = {
        volumes,
        base: "LifeLog-" + (selectedMonth || stamp(new Date(exported)).day),
        password,
        exported,
        month: selectedMonth,
        next: 0,
      };
      setBatch(current);
      await downloadVolume(current);
    } catch (error) {
      reportExportError(error);
    } finally {
      lock(false);
    }
  }
  function reportExportError(error: unknown) {
    const detail = error instanceof Error ? error.message : "";
    msg(
      t(
        `导出失败。${detail ? " " + detail : ""}`,
        `Export failed.${detail ? " " + detail : ""}`,
      ),
    );
  }
  async function nextVolume(current: ExportBatch) {
    lock(true);
    msg("");
    try {
      await downloadVolume(current);
    } catch (error) {
      reportExportError(error);
    } finally {
      lock(false);
    }
  }
  const button = (selectedMonth = "") => (
    <button
      disabled={busy || !!batch || (!!selectedMonth && !validMonth)}
      onClick={() => void download(selectedMonth)}
    >
      <ActionIcon kind="download" />
      {busy ? t("正在导出…", "Exporting…") : t("导出备份", "Export backup")}
    </button>
  );
  const scopeField = (
    <div className="backupPassword">
      <label htmlFor="backup-month">{t("导出月份", "Export month")}</label>
      <input
        id="backup-month"
        type="month"
        pattern="[0-9]{4}-(0[1-9]|1[0-2])"
        placeholder="YYYY-MM"
        aria-describedby="backup-month-help"
        value={month}
        disabled={busy || !!batch}
        onChange={(event) => setMonth(event.target.value)}
      />
      {month && (
        <button
          type="button"
          disabled={busy || !!batch}
          onClick={() => setMonth("")}
        >
          {t("改为导出全部", "Switch to all dates")}
        </button>
      )}
      <small id="backup-month-help">
        {t(
          "留空导出全部。周记按周一所属月份导出。",
          "Leave blank to export all dates. Weekly journals use the month of their Monday.",
        )}
      </small>
    </div>
  );
  const passwordField = (
    <label className="backupPassword">
      <span>{t("压缩密码", "Archive password")}</span>
      <input
        type="password"
        autoComplete="new-password"
        value={password}
        aria-label={t("压缩密码", "Archive password")}
        aria-describedby="backup-password-help"
        onChange={(event) => setPassword(event.target.value)}
      />
      <small id="backup-password-help">
        {t(
          "留空则不加密。导入时会先尝试此密码。",
          "Leave blank for an unencrypted ZIP. Import tries this password first.",
        )}
      </small>
    </label>
  );
  const notice = batch ? (
    <div className="notice" role="status">
      {message ||
        t(
          `请依次下载 ${batch.volumes.length} 个 ZIP。每个 ZIP 均可单独导入。`,
          `Download all ${batch.volumes.length} ZIPs in order. Each imports on its own.`,
        )}
      <button disabled={busy} onClick={() => void nextVolume(batch)}>
        <ActionIcon kind="download" />
        {t(
          `下载第 ${batch.next + 1} / ${batch.volumes.length} 卷`,
          `Download volume ${batch.next + 1} of ${batch.volumes.length}`,
        )}
      </button>
      <button
        disabled={busy}
        onClick={() => {
          setBatch(undefined);
          msg("");
        }}
      >
        {t("取消导出", "Cancel export")}
      </button>
    </div>
  ) : pending ? (
    <div className="notice">
      {t(
        " 请检查下载目录，确认全部 ZIP 已保存。 ",
        " Check your downloads and confirm all ZIPs were saved. ",
      )}
      <button
        onClick={() => {
          localStorage.setItem("backup-confirmed", String(pending));
          ask(0);
          tick(Date.now());
        }}
      >
        <ActionIcon kind="check" />
        {t(" 已保存备份 ", " Backup saved ")}
      </button>
      <button onClick={() => ask(0)}>
        <ActionIcon kind="cancel" />
        {t(" 未保存 ", " Not saved ")}
      </button>
    </div>
  ) : message ? (
    <div className="notice">
      {message}
      <button onClick={() => msg("")}>{t(" 关闭 ", " Close ")}</button>
    </div>
  ) : null;
  const later = Number(localStorage.getItem("backup-later")) > now;
  const reminder =
    due && !later ? (
      <div className="notice slim">
        {t(
          "已有 " + age + " 天未确认备份。",
          "It has been " +
            age +
            (age === 1 ? " day" : " days") +
            " since your last confirmed backup.",
        )}
        {button()}
        <button
          onClick={() => {
            localStorage.setItem("backup-later", String(Date.now() + DAY));
            tick(Date.now());
          }}
        >
          {t(" 明天提醒 ", " Remind me tomorrow ")}
        </button>
      </div>
    ) : null;
  return {
    button: button(month),
    scopeField,
    password,
    passwordField,
    restoreSettings,
    persistence,
    due: due && !later,
    notice,
    reminder,
    last,
  };
}
function Compare({ title, data }: { title: string; data: Content }) {
  return (
    <details className="backupComparison">
      <summary>
        {title} · {data.entries.length} {t("条", "entries")}
      </summary>
      {data.entries.map((e, i) => (
        <div className="backupComparisonEntry" key={i}>
          <time>{new Date(e.at).toLocaleString(locale())}</time>
          <div className="prose">{e.text}</div>
        </div>
      ))}
      {data.summary && (
        <div className="prose">
          {t("AI 总结", "AI summary")} · {data.summary}
        </div>
      )}
    </details>
  );
}
export function Backup({ backup }: { backup: ReturnType<typeof useBackup> }) {
  const [preferences, includePreferences] = useState(false);
  const [includeCloud, setIncludeCloud] = useState(false);
  const current = useConfig();
  const [plan, preview] = useState<Preview & { cloud?: CloudSettings }>(),
    [choices, choose] = useState<Record<string, Choice>>({});
  const [info, msg] = useState(""),
    [busy, lock] = useState(false);
  const [auto, setAuto] = useState<{
    at: number;
    days: number;
    skippedPhotos?: number;
  }>();
  const [autoError, setAutoError] = useState("");
  useEffect(() => {
    const refresh = () =>
      void latestSnapshot().then((item) =>
        setAuto(
          item
            ? {
                at: item.at,
                days: item.days,
                skippedPhotos: item.skippedPhotos,
              }
            : undefined,
        ),
      );
    refresh();
    // 自动备份失败要看得见，不能只悄悄失败。
    setAutoError(autoBackupState()?.error ?? "");
    return subscribeAutoBackup(() => {
      setAutoError(autoBackupState()?.error ?? "");
      refresh();
    });
  }, []);
  async function read(file: File) {
    lock(true);
    preview(undefined);
    choose({});
    setIncludeCloud(false);
    includePreferences(false);
    msg(t("正在检查归档…", "Checking archive…"));
    try {
      const { unpackWithPassword } = await import("../infra/export/archive");
      const {
        records: entries,
        cloud,
        extras,
      } = await unpackWithPassword(file, backup.password);
      preview({ ...(await inspectImport(entries, extras)), cloud });
      msg(
        t(
          "已校验 " + entries.length + " 天，尚未写入。",
          "Checked " + entries.length + " days. Nothing has been saved yet.",
        ),
      );
    } catch (error) {
      msg(
        t(
          "无法读取完整的 LifeLog ZIP，请检查格式、索引、密码和大小（64 MiB 以内）。",
          "Could not read a complete LifeLog ZIP. Check the format, index, password and size (up to 64 MiB).",
        ) + (error instanceof Error ? " " + error.message : ""),
      );
    } finally {
      lock(false);
    }
  }
  async function apply(p: Preview & { cloud?: CloudSettings }) {
    lock(true);
    try {
      const n = await restore(p, choices);
      let result = "";
      if (includeCloud && p.cloud) {
        try {
          restoreCloud(p.cloud);
          result = t(
            "已恢复云端模型配置。",
            "Cloud model configuration restored.",
          );
        } catch {
          result = t(
            "云端模型配置保存失败，请检查浏览器存储空间。",
            "Could not save the cloud model settings. Check browser storage space.",
          );
        }
      }
      if (preferences && p.extras?.settings) {
        try {
          backup.restoreSettings(p.extras.settings);
          result += t(
            "已恢复个人资料和界面设置。",
            " Profile and interface settings restored.",
          );
        } catch {
          result += t(
            "个人资料或界面设置未完全恢复，请检查存储空间。",
            " Some preferences could not be restored. Check storage space.",
          );
        }
      }
      result =
        t(
          "草稿 " +
            (p.extras?.drafts?.length ?? 0) +
            " 份，最近删除 " +
            (p.extras?.trash?.length ?? 0) +
            " 条。",
          "Drafts: " +
            (p.extras?.drafts?.length ?? 0) +
            ", recently deleted: " +
            (p.extras?.trash?.length ?? 0) +
            ". ",
        ) + result;
      preview(undefined);
      const skipped =
        p.fresh.length + p.conflicts.length + p.drafts.length + p.identical - n;
      if (p.extras?.photos) {
        result += t(
          ` 已导入 ${p.extras.photos.length} 张照片，跳过 ${p.skippedPhotos ?? 0} 张。`,
          ` Imported ${p.extras.photos.length} photos and skipped ${p.skippedPhotos ?? 0}.`,
        );
      }
      if (p.extras?.deletedPhotos?.length) {
        result += t(
          ` 已导入 ${p.extras.deletedPhotos.length} 条照片删除记录。`,
          ` Imported ${p.extras.deletedPhotos.length} photo deletion records.`,
        );
      }
      msg(
        t(
          "已导入 " +
            n +
            " 天，跳过 " +
            skipped +
            " 天。已导入 " +
            (p.extras?.weeks.length ?? 0) +
            " 篇周记和 " +
            (p.extras?.reviews.length ?? 0) +
            " 份回顾总结。" +
            result,
          "Imported " +
            n +
            " days and skipped " +
            skipped +
            " days. Imported " +
            (p.extras?.weeks.length ?? 0) +
            " weekly journals and " +
            (p.extras?.reviews.length ?? 0) +
            " reviews. " +
            result,
        ),
      );
    } catch (error) {
      msg(
        t(
          "本地记录已变化或存储不足。未写入，请检查空间并重新选择文件。",
          "Local records changed or storage is full. Nothing was saved. Check space and choose the file again.",
        ) + (error instanceof Error ? " " + error.message : ""),
      );
      preview(undefined);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="backups">
      <div className="backupHeading">
        <h2>{t("本地备份", "Local backups")}</h2>
        <a className="plain" href="./recovery.html">
          {t("紧急导出", "Emergency export")}
        </a>
      </div>
      <p>
        {t(
          "将日记和照片导出为 ZIP，存到「文件」或电脑。",
          "Export your diary and photos as a ZIP and save it to Files or a computer.",
        )}
      </p>
      <p role="status">
        {backup.persistence === "unsupported"
          ? t(
              "当前浏览器不支持申请持久化存储。",
              "This browser cannot request persistent storage.",
            )
          : backup.persistence === "granted"
            ? t(
                "已启用持久化存储，仍请定期备份。",
                "Persistent storage is enabled. Keep backing up regularly.",
              )
            : backup.persistence === "denied"
              ? t(
                  "浏览器未授予持久化存储，请定期备份。",
                  "The browser did not grant persistent storage. Back up regularly.",
                )
              : backup.persistence === "unknown"
                ? t(
                    "无法确认持久化存储状态，请定期备份。",
                    "Could not confirm persistent storage status. Back up regularly.",
                  )
                : ""}
      </p>
      {backup.last > 0 && (
        <p>
          {t(" 最近确认备份 · ", " Last confirmed backup · ")}
          {new Date(backup.last).toLocaleString(locale())}
        </p>
      )}
      <p>
        {t(" 本机自动备份 · ", " Automatic backup on this device · ")}
        {auto
          ? new Date(auto.at).toLocaleString(locale()) +
            " · " +
            auto.days +
            t(" 天", " days") +
            (auto.skippedPhotos
              ? t(
                  ` · 部分备份，缺少 ${auto.skippedPhotos} 张照片`,
                  ` · Partial backup, ${auto.skippedPhotos} photos missing`,
                )
              : "")
          : t("还没有", "not yet")}
      </p>
      {autoError && (
        <p role="alert">
          {t(" 自动备份失败：", " Automatic backup failed: ") + autoError}
        </p>
      )}
      <p>
        {t(
          " 备份包含日记、周记、总结、草稿、最近删除、照片、个人资料、界面设置和已保存的模型配置，不含 API Key。 ",
          " Backups include entries, weekly journals, summaries, drafts, recently deleted entries, photos, profile, preferences and model settings. API keys are excluded. ",
        )}
      </p>
      <div className="backupFields">
        {auto && (
          <button
            disabled={busy}
            onClick={() => {
              void latestSnapshot().then((item) => {
                if (item) downloadBlob(item.blob);
              });
            }}
          >
            <ActionIcon kind="download" />
            {t(
              " 下载最近一次自动备份 ",
              " Download the latest automatic backup ",
            )}
          </button>
        )}
        {backup.scopeField}
        {backup.passwordField}
        <div className="backupActions">
          {backup.button}
          <label className="file btn">
            <ActionIcon kind="upload" />
            {t(" 导入备份 ", " Import backup ")}
            <input
              aria-label={t("选择 ZIP", "Choose ZIP")}
              type="file"
              accept=".zip,application/zip"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void read(f);
              }}
            />
          </label>
        </div>
      </div>
      {info && (
        <p className="backupStatus" role="status">
          {info}
        </p>
      )}
      {plan && (
        <section className="plan" aria-labelledby="backup-preview-title">
          <h3 id="backup-preview-title">{t("导入预览", "Import preview")}</h3>
          <p className="backupPlanTotals">
            {t(
              "可新增 " +
                plan.fresh.length +
                " 天，重复 " +
                plan.identical +
                " 天，冲突 " +
                plan.conflicts.length +
                " 天。",
              "Can add " +
                plan.fresh.length +
                " days, " +
                plan.identical +
                " identical, " +
                plan.conflicts.length +
                " conflicts.",
            )}
          </p>
          {plan.extras && (
            <p>
              {t(
                "可新增 " +
                  plan.extras.weeks.length +
                  " 篇周记和 " +
                  plan.extras.reviews.length +
                  " 份回顾总结。同周或同周期已有记录时保留本地。",
                "Can add " +
                  plan.extras.weeks.length +
                  " weekly journals and " +
                  plan.extras.reviews.length +
                  " reviews. Existing local records for the same week or period are kept.",
              )}
            </p>
          )}
          {plan.extras?.drafts && (
            <p>
              {t(
                "可恢复草稿 " +
                  plan.extras.drafts.length +
                  " 份，最近删除 " +
                  (plan.extras.trash?.length ?? 0) +
                  " 条。保留原到期时间，已有草稿或原文冲突时跳过备份草稿。",
                "Available drafts: " +
                  plan.extras.drafts.length +
                  ", recently deleted: " +
                  (plan.extras.trash?.length ?? 0) +
                  ". Original expiry dates are kept. Drafts with local edits or conflicts are skipped.",
              )}
            </p>
          )}
          {plan.extras?.photos && (
            <p>
              {t(
                `可新增 ${plan.extras.photos.length} 张照片，跳过已有或已删除的 ${plan.skippedPhotos ?? 0} 张。`,
                `Can add ${plan.extras.photos.length} photos. ${plan.skippedPhotos ?? 0} existing or deleted photos will be skipped.`,
              )}
            </p>
          )}
          {!!plan.extras?.deletedPhotos?.length && (
            <p>
              {t(
                `包含 ${plan.extras.deletedPhotos.length} 条照片删除记录，可防止从旧备份中恢复这些照片。`,
                `Includes ${plan.extras.deletedPhotos.length} photo deletion records, which prevent those photos from being restored from older backups.`,
              )}
            </p>
          )}
          {plan.extras?.settings && (
            <fieldset disabled={busy}>
              <legend>
                {t(
                  "备份中的个人资料和界面设置",
                  "Profile and preferences in backup",
                )}
              </legend>
              <p>
                {plan.extras.settings.profile.nickname} ·{" "}
                {plan.extras.settings.language === "zh" ? "中文" : "English"} ·{" "}
                {plan.extras.settings.theme === "dark"
                  ? t("深色", "Dark")
                  : t("浅色", "Light")}{" "}
                ·{" "}
                {plan.extras.settings.style === "plain"
                  ? t("朴素", "Plain")
                  : t("彩色", "Colorful")}
              </p>
              <label className="restoreCloud">
                <input
                  type="checkbox"
                  checked={preferences}
                  onChange={(e) => includePreferences(e.target.checked)}
                />
                {t(
                  "恢复个人资料和界面设置",
                  "Restore profile and interface settings",
                )}
              </label>
            </fieldset>
          )}
          {plan.cloud && (
            <fieldset disabled={busy}>
              <legend>
                {t(" 备份中的云端模型 ", " Cloud model in backup ")}
              </legend>
              <p>
                {plan.cloud.model} · {plan.cloud.base}
              </p>
              <details>
                <summary>
                  {t(" 查看系统提示词 ", " View system prompts ")}
                </summary>
                <div className="prose">
                  {[
                    plan.cloud.prompt,
                    plan.cloud.weekPrompt,
                    plan.cloud.monthPrompt,
                    plan.cloud.yearPrompt,
                    plan.cloud.allPrompt,
                  ]
                    .filter(Boolean)
                    .join("\n\n")}
                </div>
              </details>
              <p>
                {t(
                  "请核对服务地址。恢复将替换当前配置。" +
                    (current.base === plan.cloud.base && current.key
                      ? "保留本机同一接口的密钥。"
                      : "不会沿用其他接口的密钥，请按需重新输入 API Key。"),
                  "Check the endpoint. Restoring replaces the current settings. " +
                    (current.base === plan.cloud.base && current.key
                      ? "The local key is kept because the endpoint matches."
                      : "Keys from other endpoints are not reused. Re-enter an API key if needed."),
                )}
              </p>
              <label className="restoreCloud">
                <input
                  type="checkbox"
                  checked={includeCloud}
                  onChange={(e) => setIncludeCloud(e.target.checked)}
                />
                {t(" 恢复云端模型配置 ", " Restore cloud model settings ")}
              </label>
            </fieldset>
          )}
          {!!plan.drafts.length && (
            <p>
              {t(
                "这些日期有草稿，暂不写入。请先保存草稿再导入。",
                "These days have drafts and are skipped for now. Save the drafts before importing.",
              )}
              {plan.drafts.join(language() === "en" ? ", " : "、")}
            </p>
          )}
          {!!plan.conflicts.length && (
            <p>
              {t(
                "请逐日选择。合并会保留不同的记录和总结，按时间排列。采用备份会覆盖当天内容，导入后无法撤销。",
                "Choose for each day. Merging keeps distinct entries and summaries in time order. Using the backup overwrites that day and cannot be undone.",
              )}
            </p>
          )}
          {plan.conflicts.map(({ local, incoming }) => (
            <fieldset
              className="backupConflict"
              key={local.day}
              disabled={busy}
            >
              <legend>{local.day}</legend>
              <Compare title={t("本地", "Local")} data={local} />
              <Compare title={t("备份", "Backup")} data={incoming} />
              <select
                aria-label={local.day + t(" 冲突处理", " Resolve conflict")}
                value={choices[local.day] ?? ""}
                onChange={(e) =>
                  choose({ ...choices, [local.day]: e.target.value as Choice })
                }
              >
                <option value="">
                  {t(" 请选择处理方式 ", " Choose an option ")}
                </option>
                <option value="local">{t(" 保留本地 ", " Keep local ")}</option>
                <option value="both">{t(" 合并两份 ", " Merge both ")}</option>
                <option value="incoming">
                  {t(" 采用备份 ", " Use backup ")}
                </option>
              </select>
            </fieldset>
          ))}
          <div className="backupPlanActions">
            <button
              className="primary"
              disabled={
                busy ||
                plan.conflicts.some((c) => !choices[c.local.day]) ||
                (!plan.fresh.length &&
                  !plan.extras?.deletedPhotos?.length &&
                  !plan.conflicts.length &&
                  !plan.extras?.weeks.length &&
                  !plan.extras?.reviews.length &&
                  !plan.extras?.drafts?.length &&
                  !plan.extras?.trash?.length &&
                  !plan.extras?.photos?.length &&
                  !preferences &&
                  !includeCloud)
              }
              onClick={() => void apply(plan)}
            >
              <ActionIcon kind="check" />
              {t(" 确认导入 ", " Confirm import ")}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                preview(undefined);
                msg(t("已取消", "Cancelled"));
              }}
            >
              <ActionIcon kind="cancel" />
              {t(" 取消 ", " Cancel ")}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
