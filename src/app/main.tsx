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
import { t, language, setLanguage } from "./language";
import { purge } from "../infra/db/local";
function App() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [lang, chooseLanguage] = useState(language);
  useEffect(() => setLanguage(lang), [lang]);
  useEffect(() => {
    const menus = () =>
      document.querySelectorAll<HTMLDetailsElement>("details.more[open]");
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      menus().forEach((menu) => {
        if (!target || !menu.contains(target)) menu.removeAttribute("open");
      });
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape")
        menus().forEach((m) => m.removeAttribute("open"));
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () =>
      document.documentElement.style.setProperty(
        "--available-height",
        viewport.height + "px",
      );
    resize();
    viewport.addEventListener("resize", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      document.documentElement.style.removeProperty("--available-height");
    };
  }, []);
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
  const english = {
    today: "Today",
    calendar: "Calendar",
    review: "Review",
    settings: "Settings",
  };
  const weeklyForm = id === "review" && new URLSearchParams(search).has("mode");
  return (
    <div className="layout" lang={lang === "en" ? "en" : "zh-CN"}>
      <aside>
        <strong>LifeLog</strong>
        <nav aria-label={t("主导航", "Main navigation")}>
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
              <span>{t(name, english[key])}</span>
            </NavLink>
          ))}
        </nav>
        <footer>
          {id === "today" && backup.button}
          {t(" 日记只保存在此浏览器 ", " Entries are stored in this browser ")}
        </footer>
      </aside>
      <main className={id}>
        <Status updates={updates}>{backup.notice}</Status>
        <h1
          className={id === "today" || weeklyForm ? "sr-only" : ""}
          tabIndex={-1}
          ref={title}
        >
          {t(label, english[id])}
        </h1>
        {data === undefined ? (
          <p>{t(" 正在打开本地日记… ", " Opening your diary… ")}</p>
        ) : !data ? (
          <p role="alert">
            {t(
              " 无法打开浏览器存储，请检查可用空间和站点权限。 ",
              " Cannot open browser storage. Check disk space and site permissions. ",
            )}
          </p>
        ) : id === "today" ? (
          <Editor
            key={search}
            initial={new URLSearchParams(search).get("day")}
            today={today}
            focus={new URLSearchParams(search).has("day")}
          />
        ) : id === "settings" ? (
          <>
            <section className="language">
              <h2>语言 · Language</h2>
              <div
                className="segments languageSwitch"
                role="group"
                aria-label="Language"
              >
                {(["zh", "en"] as const).map((code, i) => (
                  <button
                    key={code}
                    aria-label={["中文", "English"][i]}
                    aria-pressed={lang === code}
                    onClick={() => {
                      setLanguage(code);
                      chooseLanguage(code);
                    }}
                  >
                    <span aria-hidden="true">{["中", "EN"][i]}</span>
                  </button>
                ))}
              </div>
            </section>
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
