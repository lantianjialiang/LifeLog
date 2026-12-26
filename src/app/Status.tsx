import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { useEffect, useRef, useState } from "react";
import license from "../../LICENSE?raw";
import { version } from "../../package.json";

export function useUpdates() {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [waiting, setWaiting] = useState<ServiceWorker>();
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [ready, setReady] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);

  async function check(manual = false) {
    const reg = registration.current;
    if (!reg || !navigator.onLine || document.hidden) return;
    if (reg.waiting) {
      setWaiting(reg.waiting);
      return;
    }
    setChecking(true);
    setMessage("");
    try {
      await reg.update();
      setError(false);
      if (reg.waiting) setWaiting(reg.waiting);
      else if (manual && !reg.installing)
        setMessage(t("已是最新版本", "You are up to date"));
    } catch {
      if (manual)
        setMessage(
          t("检查失败，请稍后重试", "Update check failed. Try again later."),
        );
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    const events = new AbortController();
    const { signal } = events;
    const resume = () => {
      setOffline(!navigator.onLine);
      void check();
    };
    window.addEventListener("online", resume, { signal });
    window.addEventListener("offline", resume, { signal });
    window.addEventListener("pageshow", resume, { signal });
    document.addEventListener("visibilitychange", resume, { signal });
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((reg) => {
          if (signal.aborted) return;
          registration.current = reg;
          setReady(true);
          const watch = () => {
            const worker = reg.installing;
            if (!worker || !reg.active) return;
            setMessage("");
            worker.addEventListener(
              "statechange",
              () => {
                if (worker.state === "installed") setWaiting(worker);
                if (worker.state === "redundant")
                  setMessage(
                    t(
                      "更新下载失败，请重试",
                      "Update download failed. Try again.",
                    ),
                  );
              },
              { signal },
            );
          };
          reg.addEventListener("updatefound", watch, { signal });
          watch();
          if (reg.waiting) setWaiting(reg.waiting);
          else if (reg.active && !reg.installing) void check();
        })
        .catch(() => setError(true));
    }
    return () => events.abort();
  }, []);

  function apply() {
    if (!waiting || applying) return;
    if (waiting.state === "activated" || waiting.state === "redundant") {
      window.location.reload();
      return;
    }
    setApplying(true);
    waiting.addEventListener("statechange", () => {
      if (waiting.state === "activated") window.location.reload();
      if (waiting.state === "redundant") {
        setApplying(false);
        setWaiting(undefined);
        setError(true);
      }
    });
    waiting.postMessage({ type: "SKIP_WAITING" });
  }

  return {
    offline,
    waiting,
    checking,
    ready,
    applying,
    error,
    message,
    apply,
    dismiss: () => setWaiting(undefined),
    check: () => void check(true),
  };
}

type Props = { updates: ReturnType<typeof useUpdates> };

export function CheckForUpdates({ updates }: Props) {
  return (
    <div className="meUpdate">
      <button
        className="soft"
        disabled={
          !updates.ready ||
          updates.offline ||
          updates.checking ||
          updates.applying
        }
        onClick={updates.check}
      >
        <ActionIcon kind="restore" />
        {updates.checking
          ? t("正在检查…", "Checking…")
          : t("检查更新", "Check for updates")}
      </button>
      {!updates.waiting && updates.message && (
        <p role="status">{updates.message}</p>
      )}
    </div>
  );
}

export function About() {
  return (
    <>
      <section className="about">
        <h2>{t(" 关于 ", " About ")}</h2>
        <div className="identity">
          <img src="./icon-192.png" alt="" width="46" height="46" />
          <div>
            <h3>LifeLog</h3>
            <p>
              {t(" 版本 ", " Version ")}
              {version}
            </p>
          </div>
        </div>
        <details>
          <summary>
            {t(" 开源许可 ", " Open-source license ")}
            <span>MIT ›</span>
          </summary>
          <p lang="en">{license}</p>
        </details>
      </section>
      <p className="copyright">© 2026 lantianjialiang</p>
    </>
  );
}

export function Status({
  children,
  updates,
}: Props & { children: React.ReactNode }) {
  return (
    <div role="status">
      {children}
      {updates.offline && (
        <p>
          {t(
            " 当前离线，可继续记录。 ",
            " You're offline. You can still write. ",
          )}
        </p>
      )}
      {updates.error && (
        <p>
          {t(
            " 离线支持或更新失败，请联网后刷新。 ",
            " Offline setup or update failed. Refresh when online. ",
          )}
        </p>
      )}
      {updates.waiting && (
        <div className="updateNotice">
          <p>
            {t(
              " 新版本可用。请先保存正在编辑的内容。 ",
              " An update is available. Save your work first. ",
            )}
          </p>
          <button disabled={updates.applying} onClick={updates.dismiss}>
            {t(" 稍后 ", " Later ")}
          </button>
          <button
            className="primary"
            disabled={updates.applying}
            onClick={updates.apply}
          >
            <ActionIcon kind="check" />
            {updates.applying
              ? t("正在更新…", "Updating…")
              : t("确认更新并重载", "Update and reload")}
          </button>
        </div>
      )}
    </div>
  );
}
