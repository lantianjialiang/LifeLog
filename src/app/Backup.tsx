import { useState } from "react";
import { db, snapshot, type Page } from "../infra/db/local";
import { inspectImport } from "../infra/db/restore";
import { stamp } from "../domain/dates";
type Preview = Awaited<ReturnType<typeof inspectImport>>;
export function Backup({ pages }: { pages: Page[] }) {
  const [info, msg] = useState(""),
    [busy, lock] = useState(false);
  const [plan, preview] = useState<Preview>();
  const days = pages.filter((p) => p.entries.length || p.summary);
  const stale = days.filter((p) => p.summary && p.stale).length;
  async function run(action: () => Promise<void>, failure: string) {
    lock(true);
    msg("正在处理…");
    try {
      await action();
    } catch {
      msg(failure);
    } finally {
      lock(false);
    }
  }
  async function download() {
    const drafts = await db.drafts.count();
    if (
      !confirm(
        "导出 " +
          days.length +
          " 天的明文日记和已保存总结。历史版本、未保存预览和 " +
          drafts +
          " 份草稿不包含在内。请妥善保管，继续吗？",
      )
    ) {
      msg("已取消");
      return;
    }
    const { pack } = await import("../infra/export/archive");
    const file = await pack(days.map(snapshot));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "LifeLog-" + stamp(new Date()).day + ".zip";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    msg("已请求下载，请检查下载目录。");
  }
  async function read(file: File) {
    preview(undefined);
    const { unpack } = await import("../infra/export/archive");
    const entries = await unpack(file);
    preview(await inspectImport(entries));
    msg("已校验 " + entries.length + " 天，尚未写入。");
  }
  async function apply(plan: Preview) {
    const result = await inspectImport(plan.fresh, true);
    preview(undefined);
    msg(
      "已导入 " +
        result.fresh.length +
        " 天，跳过 " +
        (plan.identical +
          plan.conflicts.length +
          result.conflicts.length +
          result.identical) +
        " 天。",
    );
  }
  return (
    <>
      <section>
        <h2>导出日记</h2>
        <p>
          共 {days.length} 天。按月归档，每天的原文与 AI
          总结分开保存，每条原文保留记录时间。
        </p>
        {stale > 0 && (
          <p>其中 {stale} 天的原文已更新，导出仍保留之前的总结。</p>
        )}
        <button
          className="primary"
          disabled={busy || !days.length}
          onClick={() =>
            void run(
              download,
              "导出失败，请检查空间。归档和解压后内容各限 64 MiB。",
            )
          }
        >
          导出 ZIP
        </button>
      </section>
      <section>
        <h2>导入日记</h2>
        <p>选择本应用导出的完整 ZIP。已有日记或草稿的日期会跳过。</p>
        <input
          aria-label="选择 ZIP"
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              void run(
                () => read(file),
                "无法导入，请检查 ZIP 格式、索引和完整性，文件及解压内容各限 64 MiB。",
              );
          }}
        />
        <p role="status">{info}</p>
        {plan && (
          <article>
            <p>
              可新增 {plan.fresh.length} 天，重复 {plan.identical} 天，冲突{" "}
              {plan.conflicts.length} 天。
            </p>
            {plan.conflicts.length > 0 && (
              <p>跳过日期 {plan.conflicts.join("、")}</p>
            )}
            <button
              className="primary"
              disabled={busy || !plan.fresh.length}
              onClick={() =>
                void run(
                  () => apply(plan),
                  "写入失败，未导入。请检查浏览器剩余空间。",
                )
              }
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
          </article>
        )}
      </section>
    </>
  );
}
