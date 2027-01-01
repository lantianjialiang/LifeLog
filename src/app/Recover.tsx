import { useEffect, useState } from "react";
import { t } from "./language";
import { version } from "../../package.json";

/**
 * 清掉 Service Worker 与缓存，让下一次加载重新从网络取回应用外壳。
 * 只动 Cache Storage，不碰 IndexedDB 与 localStorage，日记内容不受影响。
 */
async function resetAppShell() {
  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((one) => one.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    /* 清理失败也照常刷新 */
  }
  location.reload();
}

/** 测一下站点本身能不能连通，手机上排查白屏时最有用。 */
async function probeSite() {
  const started = Date.now();
  try {
    const reply = await fetch("./index.html", { cache: "no-store" });
    const text = await reply.text();
    return /LifeLog/i.test(text)
      ? t(
          `站点可访问（${Date.now() - started} ms）`,
          `Site reachable (${Date.now() - started} ms)`,
        )
      : t("站点返回了异常内容", "The site returned unexpected content");
  } catch (error) {
    return t(
      `连不上站点：${error instanceof Error ? error.message : "网络错误"}`,
      `Cannot reach the site: ${error instanceof Error ? error.message : "network error"}`,
    );
  }
}

/** 手机上没有开发者工具，攒一份可粘贴的报告。 */
async function diagnostics(error?: Error) {
  const lines: string[] = [];
  lines.push("LifeLog 诊断 v" + version + " · " + new Date().toISOString());
  lines.push("页面 " + location.href);
  lines.push("浏览器 " + navigator.userAgent);
  if (error) {
    lines.push("错误 " + error.message);
    lines.push(error.stack || "");
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    lines.push(
      "Service Worker " +
        JSON.stringify({
          controller: navigator.serviceWorker.controller?.scriptURL ?? null,
          active: reg?.active?.state ?? null,
          waiting: reg?.waiting?.state ?? null,
        }),
    );
  } catch {
    /* 读不到就跳过 */
  }
  try {
    const dbs = await indexedDB.databases();
    lines.push(
      "数据库 " + (dbs.map((d) => `${d.name}@${d.version}`).join(", ") || "无"),
    );
  } catch {
    /* 读不到就跳过 */
  }
  try {
    const names = await caches.keys();
    for (const name of names) {
      const cache = await caches.open(name);
      const entries = await cache.keys();
      lines.push(
        "缓存 " +
          name +
          " → " +
          entries.map((one) => new URL(one.url).pathname).join(", "),
      );
    }
  } catch {
    /* 读不到就跳过 */
  }
  return lines.join("\n");
}

/** 复制到剪贴板。iOS 也要能用，所以留一个老办法兜底。 */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function Recover({
  title,
  detail,
  error,
}: {
  title: string;
  detail?: string;
  error?: Error;
}) {
  const [note, setNote] = useState("");
  const [report, setReport] = useState("");
  // 提前把诊断信息备好：点「复制诊断信息」时手势还在，剪贴板才写得进去。
  useEffect(() => {
    void diagnostics(error).then(setReport);
  }, [error]);
  function copyDiagnostics() {
    const done = (text: string) =>
      void copyText(text).then((ok) =>
        setNote(
          ok
            ? t(
                "诊断信息已复制，可直接粘贴给我。",
                "Diagnostics copied. Paste them to me.",
              )
            : t(
                "复制失败，请长按上面的文字复制。",
                "Copy failed. Long-press the text above to copy it.",
              ),
        ),
      );
    if (report) {
      done(report);
      return;
    }
    void diagnostics(error).then((text) => {
      setReport(text);
      done(text);
    });
  }
  return (
    <div className="recover" role="alert">
      <h2>{title}</h2>
      {detail && <p className="recoverDetail">{detail}</p>}
      <div className="recoverActions">
        <a className="recoverPrimary" href="./recovery.html">
          {t("紧急导出日记", "Emergency diary export")}
        </a>
        <button onClick={() => location.reload()}>
          {t("重新加载", "Reload")}
        </button>
      </div>
      <p className="recoverHint">
        {t(
          "请先紧急导出。清除缓存不会删除日记内容。删除主屏幕图标或清除网站数据可能导致日记丢失。",
          "Export first. Clearing the app cache keeps your diary. Removing the Home Screen app or clearing website data can erase it.",
        )}
      </p>
      <div className="recoverTools">
        <button onClick={() => void resetAppShell()}>
          {t("清除缓存并重载", "Clear cache and reload")}
        </button>
        <button
          onClick={() => {
            void probeSite().then(setNote);
          }}
        >
          {t("测试网络连接", "Test connection")}
        </button>
        <button onClick={copyDiagnostics}>
          {t("复制诊断信息", "Copy diagnostics")}
        </button>
      </div>
      {note && (
        <p className="recoverDetail recoverNote" role="status">
          {note}
        </p>
      )}
      {report && (
        <textarea
          className="recoverReport"
          readOnly
          value={report}
          aria-label={t("诊断信息", "Diagnostics")}
        />
      )}
    </div>
  );
}
