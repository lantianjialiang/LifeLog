import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { useEffect, useRef, useState } from "react";

const autoUpdateKey = "lifelog-auto-update";

/** 用户可以关掉自动检查更新，只保留手动检查。 */
function readAutoUpdate() {
  try {
    return localStorage.getItem(autoUpdateKey) !== "off";
  } catch {
    return true;
  }
}

function writeAutoUpdate(on: boolean) {
  try {
    localStorage.setItem(autoUpdateKey, on ? "on" : "off");
  } catch {
    /* 存储不可用时只在当前会话生效 */
  }
}

type ManualCheck = { worker?: ServiceWorker };

export function useUpdates() {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [waiting, setWaiting] = useState<ServiceWorker>();
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [ready, setReady] = useState(false);
  const [auto, chooseAuto] = useState(readAutoUpdate);
  const autoRef = useRef(auto);
  const manualCheck = useRef<ManualCheck | undefined>(undefined);
  const checkingRef = useRef(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);

  function setAuto(on: boolean) {
    autoRef.current = on;
    chooseAuto(on);
    writeAutoUpdate(on);
    if (on) {
      void check();
    } else {
      manualCheck.current = undefined;
      setWaiting(undefined);
      setMessage("");
    }
  }

  async function check(manual = false) {
    if (!manual && !autoRef.current) return;
    const reg = registration.current;
    if (!reg || !navigator.onLine || document.hidden) return;
    if (reg.waiting) {
      setWaiting(reg.waiting);
      return;
    }
    if (checkingRef.current) return;
    const request: ManualCheck | undefined = manual ? {} : undefined;
    if (request) manualCheck.current = request;
    checkingRef.current = true;
    setChecking(true);
    setMessage("");
    try {
      await reg.update();
      if (request ? manualCheck.current !== request : !autoRef.current) return;
      setError(false);
      if (reg.waiting) {
        if (request) manualCheck.current = undefined;
        setWaiting(reg.waiting);
      } else if (request) {
        request.worker ??= reg.installing ?? undefined;
        if (!request.worker) {
          manualCheck.current = undefined;
          setMessage(t("已是最新版本", "You are up to date"));
        }
      }
    } catch {
      if (request && manualCheck.current === request) {
        manualCheck.current = undefined;
        setMessage(
          t("检查失败，请稍后重试", "Update check failed. Try again later."),
        );
      }
    } finally {
      checkingRef.current = false;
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
            const request = manualCheck.current;
            if (request) request.worker ??= worker;
            if (autoRef.current || request?.worker === worker) setMessage("");
            worker.addEventListener(
              "statechange",
              () => {
                const state = worker.state;
                if (state !== "installed" && state !== "redundant") return;
                const manual = manualCheck.current?.worker === worker;
                if (!autoRef.current && !manual) return;
                if (manual) manualCheck.current = undefined;
                if (state === "installed") setWaiting(worker);
                else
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
          if (reg.waiting) {
            if (autoRef.current) setWaiting(reg.waiting);
          } else if (reg.active && !reg.installing) void check();
        })
        .catch(() => setError(true));
    }
    return () => events.abort();
  }, []);

  function apply() {
    if (!waiting || applying) return;
    manualCheck.current = undefined;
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
    auto,
    setAuto,
    apply,
    dismiss: () => {
      manualCheck.current = undefined;
      setWaiting(undefined);
    },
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
          <div className="updateNoticeActions">
            <button disabled={updates.applying} onClick={updates.dismiss}>
              {t(" 稍后 ", " Later ")}
            </button>
            <button
              className="primary"
              disabled={updates.applying}
              onClick={updates.apply}
            >
              <ActionIcon kind="check" />
              <span>
                {updates.applying
                  ? t("正在更新…", "Updating…")
                  : t("确认更新并重载", "Update and reload")}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
