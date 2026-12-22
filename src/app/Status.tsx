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
      else if (manual && !reg.installing) setMessage("已是最新版本");
    } catch {
      if (manual) setMessage("检查失败，请稍后重试");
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
          const watch = () => {
            const worker = reg.installing;
            if (!worker || !reg.active) return;
            setMessage("");
            worker.addEventListener(
              "statechange",
              () => {
                if (worker.state === "installed") setWaiting(worker);
                if (worker.state === "redundant")
                  setMessage("更新下载失败，请重试");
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
    applying,
    error,
    message,
    apply,
    dismiss: () => setWaiting(undefined),
    check: () => void check(true),
  };
}

type Props = { updates: ReturnType<typeof useUpdates> };

export function About({ updates }: Props) {
  return (
    <>
      <section className="about">
        <h2>关于</h2>
        <div className="identity">
          <img src="./icon-192.png" alt="" width="46" height="46" />
          <div>
            <h3>LifeLog</h3>
            <p>版本 {version}</p>
          </div>
          <button
            className="soft"
            disabled={
              !import.meta.env.PROD ||
              !("serviceWorker" in navigator) ||
              updates.offline ||
              updates.checking ||
              updates.applying
            }
            onClick={updates.check}
          >
            {updates.checking ? "正在检查…" : "检查更新"}
          </button>
        </div>
        {!updates.waiting && updates.message && (
          <p role="status">{updates.message}</p>
        )}
        <details>
          <summary>
            开源许可<span>MIT ›</span>
          </summary>
          <p lang="en">{license}</p>
        </details>
      </section>
      <p className="copyright">© 2026 @lantianjiliang</p>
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
      {updates.offline && <p>当前离线，可继续记录。</p>}
      {updates.error && <p>离线支持或更新失败，请联网后刷新。</p>}
      {updates.waiting && (
        <div className="updateNotice">
          <p>新版本可用。请先保存正在编辑的内容。</p>
          <button disabled={updates.applying} onClick={updates.dismiss}>
            稍后
          </button>
          <button
            className="primary"
            disabled={updates.applying}
            onClick={updates.apply}
          >
            {updates.applying ? "正在更新…" : "确认更新并重载"}
          </button>
        </div>
      )}
    </div>
  );
}
