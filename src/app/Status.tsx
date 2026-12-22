/// <reference types="vite-plugin-pwa/client" />
import { useEffect, useState } from "react";
import { registerSW } from "virtual:pwa-register";
export function Status({ children }: { children: React.ReactNode }) {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [error, setError] = useState(false);
  const [apply, setApply] = useState<() => Promise<void>>();
  useEffect(() => {
    const check = () => setOffline(!navigator.onLine);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    if (import.meta.env.PROD) {
      const update = registerSW({
        immediate: true,
        onNeedRefresh() {
          setApply(() => update);
        },
        onRegisterError() {
          setError(true);
        },
      });
    }
    return () => {
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  return (
    <div role="status">
      {children}
      {offline && <p>当前离线，可继续记录。</p>}
      {error && <p>离线支持或更新失败，请联网后刷新。</p>}
      {apply && (
        <>
          <p>新版本可用。请确认没有未保存的内容。</p>
          <button
            onClick={() => {
              apply().catch(() => setError(true));
            }}
          >
            确认更新并重载
          </button>
          <button onClick={() => setApply(undefined)}>稍后</button>
        </>
      )}
    </div>
  );
}
