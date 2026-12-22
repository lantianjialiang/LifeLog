import { createRoot } from "react-dom/client";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { HashRouter, NavLink, Navigate, useLocation } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Model } from "./Model";
import { Backup, useBackup } from "./Backup";
import { Status } from "./Status";
import { pages } from "./pages";
import { stamp } from "../domain/dates";
import { db } from "../infra/db/local";
import { Editor } from "./Editor";
import { Calendar } from "./Calendar";
import { Month } from "./Month";
import "./style.css";
function App() {
  const { pathname, search } = useLocation();
  const page = pages.find(([id]) => pathname === "/" + id);
  const title = useRef<HTMLHeadingElement>(null);
  const [today, setToday] = useState(() => stamp(new Date()).day);
  useEffect(() => {
    const tick = () => setToday(stamp(new Date()).day);
    const t = setInterval(tick, 30000);
    window.addEventListener("pageshow", tick);
    return () => {
      clearInterval(t);
      window.removeEventListener("pageshow", tick);
    };
  }, []);
  useLayoutEffect(() => {
    title.current?.focus();
    window.scrollTo(0, 0);
  }, [pathname]);
  const data = useLiveQuery(async () => {
    try {
      return await db.pages.reverse().toArray();
    } catch {
      return null;
    }
  });
  const backup = useBackup(data ?? []);
  if (!page) return <Navigate to="/today" replace />;
  const [id, label] = page;
  return (
    <div className="layout">
      <aside>
        <strong>LifeLog</strong>
        <nav aria-label="主导航">
          {pages.map(([key, name, path]) => (
            <NavLink key={key} to={"/" + key}>
              <svg aria-hidden viewBox="0 0 24 24">
                <path d={path} />
              </svg>
              <span>{name}</span>
            </NavLink>
          ))}
        </nav>
        <footer>
          {id === "today" && backup.button}
          日记只保存在此浏览器 · © 2026 @lantianjiliang · MIT
        </footer>
      </aside>
      <main className={id}>
        <Status>{backup.notice}</Status>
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
            pages={data}
          />
        ) : id === "settings" ? (
          <div className="settingsGrid">
            <Model />
            <Backup backup={backup} />
          </div>
        ) : id === "calendar" ? (
          <Calendar pages={data} today={today} />
        ) : (
          <Month pages={data} today={today} />
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <HashRouter>
    <App />
  </HashRouter>,
);
