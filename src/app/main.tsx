import { createRoot } from "react-dom/client";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  HashRouter,
  NavLink,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Model, restoreKey } from "./Model";
import { Backup, useBackup } from "./Backup";
import { Status, useUpdates, About } from "./Status";
import { pages } from "./pages";
import { stamp } from "../domain/dates";
import { backupDates } from "../infra/db/local";
import { Editor } from "./Editor";
import { Calendar } from "./Calendar";
import { Month } from "./Month";
import "./style.css";
import "./journal.css";
import { Trash } from "./Trash";
import { purge } from "../infra/db/local";
function App() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const updates = useUpdates();
  const tap = useRef<React.Touch | null>(null);
  const page = pages.find(([id]) => pathname === "/" + id);
  const title = useRef<HTMLHeadingElement>(null);
  const [today, setToday] = useState(() => stamp(new Date()).day);
  useEffect(() => {
    const clean = () => void purge().catch(() => undefined);
    clean();
    const cleanup = setInterval(clean, 60000);
    const tick = () => setToday(stamp(new Date()).day);
    const t = setInterval(tick, 30000);
    window.addEventListener("pageshow", tick);
    return () => {
      clearInterval(t);
      clearInterval(cleanup);
      window.removeEventListener("pageshow", tick);
    };
  }, []);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.parentElement?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [pathname]);
  const data = useLiveQuery(async () => {
    try {
      return await backupDates();
    } catch {
      return null;
    }
  });
  const backup = useBackup(data);
  if (!page) return <Navigate to="/today" replace />;
  const [id, label] = page;
  return (
    <div className="layout">
      <aside>
        <strong>LifeLog</strong>
        <nav aria-label="主导航">
          {pages.map(([key, name, path]) => (
            <NavLink
              key={key}
              to={"/" + key}
              onTouchStart={(event) => {
                tap.current =
                  event.touches.length === 1 ? event.touches[0]! : null;
              }}
              onTouchCancel={() => {
                tap.current = null;
              }}
              onTouchEnd={(event) => {
                const start = tap.current;
                tap.current = null;
                const end = event.changedTouches[0];
                if (
                  !start ||
                  !end ||
                  start.identifier !== end.identifier ||
                  Math.hypot(
                    start.clientX - end.clientX,
                    start.clientY - end.clientY,
                  ) > 10 ||
                  !event.cancelable
                )
                  return;
                // Handle the tap before keyboard dismissal can swallow the synthetic click.
                event.preventDefault();
                if (key !== id || search) void navigate("/" + key);
              }}
            >
              <svg aria-hidden viewBox="0 0 24 24">
                <path d={path} />
              </svg>
              <span>{name}</span>
            </NavLink>
          ))}
        </nav>
        <footer>
          {id === "today" && backup.button}
          日记只保存在此浏览器
        </footer>
      </aside>
      <main className={id}>
        <Status updates={updates}>{backup.notice}</Status>
        <h1
          className={id === "today" ? "sr-only" : ""}
          tabIndex={-1}
          ref={title}
        >
          {label}
        </h1>
        {data === undefined ? (
          <p>正在打开本地日记…</p>
        ) : !data ? (
          <p role="alert">无法打开浏览器存储，请检查可用空间和站点权限。</p>
        ) : id === "today" ? (
          <Editor
            key={search}
            initial={new URLSearchParams(search).get("day")}
            today={today}
            focus={new URLSearchParams(search).has("day")}
          />
        ) : id === "settings" ? (
          <>
            <div className="settingsGrid">
              <Model />
              <div className="stack">
                <Trash />
                <Backup backup={backup} />
                <About updates={updates} />
              </div>
            </div>
          </>
        ) : id === "calendar" ? (
          <Calendar today={today} />
        ) : (
          <Month today={today} />
        )}
      </main>
    </div>
  );
}
void restoreKey().then(() =>
  createRoot(document.getElementById("root")!).render(
    <HashRouter useTransitions={false}>
      <App />
    </HashRouter>,
  ),
);
