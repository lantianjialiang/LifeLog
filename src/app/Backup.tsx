import { useEffect, useState } from "react";
import {
  db,
  snapshot,
  type backupDates,
  type Content,
} from "../infra/db/local";
import {
  inspectImport,
  restore,
  type Preview,
  type Choice,
} from "../infra/db/restore";
import { stamp } from "../domain/dates";
import { useConfig, restoreCloud } from "./Model";
import type { CloudSettings } from "../infra/export/archive";
const DAY = 86400000;
export function useBackup(
  dates: Awaited<ReturnType<typeof backupDates>> | null | undefined,
) {
  const config = useConfig();
  const [persistence, setPersistence] = useState("");
  useEffect(() => {
    async function persist() {
      const storage = navigator.storage;
      if (!storage?.persist) return "当前浏览器不支持申请持久化存储。";
      if ((await storage.persisted?.()) || (await storage.persist()))
        return "已启用持久化存储，仍请定期备份。";
      return "浏览器未授予持久化存储，请定期备份。";
    }
    persist()
      .then(setPersistence)
      .catch(() => setPersistence("无法确认持久化存储状态，请定期备份。"));
  }, []);
  const [now, tick] = useState(Date.now);
  const [busy, lock] = useState(false),
    [message, msg] = useState(""),
    [pending, ask] = useState(0);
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
  async function download() {
    lock(true);
    msg("");
    try {
      const exported = Date.now();
      const days = await db.pages
        .reverse()
        .filter((p) => !!(p.entries.length || p.summary))
        .toArray();
      const drafts = await db.drafts.count();
      if (
        !confirm(
          "导出 " +
            days.length +
            " 天的明文日记和总结。历史版本、未保存预览和 " +
            drafts +
            " 份草稿不包含在内。" +
            (config.model
              ? "包含云端模型名称、接口地址和提示词，不含 API Key。"
              : "") +
            (days.some((p) => p.stale) ? "部分总结对应旧原文。" : "") +
            "请妥善保管，继续吗？",
        )
      )
        return;
      const { pack } = await import("../infra/export/archive");
      const file = await pack(
        days.map(snapshot),
        config.model ? config : undefined,
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = "LifeLog-" + stamp(new Date()).day + ".zip";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      ask(exported);
    } catch {
      msg("导出失败，请检查存储空间。归档和解压内容各限 64 MiB。");
    } finally {
      lock(false);
    }
  }
  const button = (
    <button
      disabled={busy || (!oldest && !config.model)}
      onClick={() => void download()}
    >
      {busy ? "正在导出…" : "导出备份"}
    </button>
  );
  const notice = pending ? (
    <div className="notice">
      请检查下载目录，确认 ZIP 已保存。
      <button
        onClick={() => {
          localStorage.setItem("backup-confirmed", String(pending));
          ask(0);
          tick(Date.now());
        }}
      >
        已保存备份
      </button>
      <button onClick={() => ask(0)}>未保存</button>
    </div>
  ) : message ? (
    <div className="notice">
      {message}
      <button onClick={() => msg("")}>关闭</button>
    </div>
  ) : due ? (
    <div className="notice">
      已有 {age} 天未确认备份，建议导出日记。{button}
      <button
        onClick={() => {
          localStorage.setItem("backup-later", String(Date.now() + DAY));
          tick(Date.now());
        }}
      >
        明天提醒
      </button>
    </div>
  ) : null;
  return {
    button,
    persistence,
    notice:
      !pending && !message && Number(localStorage.getItem("backup-later")) > now
        ? null
        : notice,
    last,
  };
}
function Compare({ title, data }: { title: string; data: Content }) {
  return (
    <details>
      <summary>
        {title} · {data.entries.length} 条
      </summary>
      {data.entries.map((e, i) => (
        <div key={i}>
          <time>{new Date(e.at).toLocaleString()}</time>
          <div className="prose">{e.text}</div>
        </div>
      ))}
      {data.summary && <div className="prose">AI 总结 · {data.summary}</div>}
    </details>
  );
}
export function Backup({ backup }: { backup: ReturnType<typeof useBackup> }) {
  const [includeCloud, setIncludeCloud] = useState(false);
  const current = useConfig();
  const [plan, preview] = useState<Preview & { cloud?: CloudSettings }>(),
    [choices, choose] = useState<Record<string, Choice>>({});
  const [info, msg] = useState(""),
    [busy, lock] = useState(false);
  async function read(file: File) {
    lock(true);
    preview(undefined);
    choose({});
    setIncludeCloud(false);
    msg("正在检查归档…");
    try {
      const { unpack } = await import("../infra/export/archive");
      const { records: entries, cloud } = await unpack(file);
      preview({ ...(await inspectImport(entries)), cloud });
      msg("已校验 " + entries.length + " 天，尚未写入。");
    } catch {
      msg(
        "无法读取完整的 LifeLog ZIP，请检查格式、索引和大小（64 MiB 以内）。",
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
          result = "已恢复云端模型配置。";
        } catch {
          result = "云端模型配置保存失败，请检查浏览器存储空间。";
        }
      }
      preview(undefined);
      msg(
        "已导入 " +
          n +
          " 天，跳过 " +
          (p.fresh.length +
            p.conflicts.length +
            p.drafts.length +
            p.identical -
            n) +
          " 天。" +
          result,
      );
    } catch {
      msg("本地记录已变化或存储不足。未写入，请检查空间并重新选择文件。");
      preview(undefined);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="backups">
      <h2>数据与备份</h2>
      <p>日记保存在此浏览器，清除浏览数据会丢失。</p>
      <p role="status">{backup.persistence}</p>
      {backup.last > 0 && (
        <p>最近确认备份 · {new Date(backup.last).toLocaleString()}</p>
      )}
      <p>备份包含已保存的云端模型配置，不含 API Key。</p>
      {backup.button}
      <label className="file btn">
        导入备份
        <input
          aria-label="选择 ZIP"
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
      {info && <p role="status">{info}</p>}
      {plan && (
        <div className="plan">
          <p>
            可新增 {plan.fresh.length} 天，重复 {plan.identical} 天，冲突{" "}
            {plan.conflicts.length} 天。
          </p>
          {plan.cloud && (
            <fieldset disabled={busy}>
              <legend>备份中的云端模型</legend>
              <p>
                {plan.cloud.model} · {plan.cloud.base}
              </p>
              <details>
                <summary>查看系统提示词</summary>
                <div className="prose">
                  {[
                    plan.cloud.prompt,
                    plan.cloud.monthPrompt,
                    plan.cloud.yearPrompt,
                    plan.cloud.allPrompt,
                  ]
                    .filter(Boolean)
                    .join("\n\n")}
                </div>
              </details>
              <p>
                请核对服务地址。恢复将替换当前配置。
                {current.base === plan.cloud.base && current.key
                  ? "保留本机同一接口的密钥。"
                  : "不会沿用其他接口的密钥，请按需重新输入 API Key。"}
              </p>
              <label className="restoreCloud">
                <input
                  type="checkbox"
                  checked={includeCloud}
                  onChange={(e) => setIncludeCloud(e.target.checked)}
                />
                恢复云端模型配置
              </label>
            </fieldset>
          )}
          {!!plan.drafts.length && (
            <p>
              这些日期有草稿，暂不写入。请先保存草稿再导入。
              {plan.drafts.join("、")}
            </p>
          )}
          {!!plan.conflicts.length && (
            <p>
              请逐日选择。合并会保留不同的记录和总结，按时间排列。采用备份或合并前，当前版本会保留在历史中。
            </p>
          )}
          {plan.conflicts.map(({ local, incoming }) => (
            <fieldset key={local.day} disabled={busy}>
              <legend>{local.day}</legend>
              <Compare title="本地" data={local} />
              <Compare title="备份" data={incoming} />
              <select
                aria-label={local.day + " 冲突处理"}
                value={choices[local.day] ?? ""}
                onChange={(e) =>
                  choose({ ...choices, [local.day]: e.target.value as Choice })
                }
              >
                <option value="">请选择处理方式</option>
                <option value="local">保留本地</option>
                <option value="both">合并两份</option>
                <option value="incoming">采用备份</option>
              </select>
            </fieldset>
          ))}
          <button
            className="primary"
            disabled={
              busy ||
              plan.conflicts.some((c) => !choices[c.local.day]) ||
              (!plan.fresh.length && !plan.conflicts.length && !includeCloud)
            }
            onClick={() => void apply(plan)}
          >
            确认导入
          </button>
          <button
            disabled={busy}
            onClick={() => {
              preview(undefined);
              msg("已取消");
            }}
          >
            取消
          </button>
        </div>
      )}
    </section>
  );
}
