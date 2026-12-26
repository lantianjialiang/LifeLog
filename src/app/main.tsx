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
import { restoreKey } from "./Model";
import { useBackup } from "./Backup";
import { Status, useUpdates } from "./Status";
import { pages } from "./pages";
import { stamp } from "../domain/dates";
import { backupDates } from "../infra/db/local";
import { Editor } from "./Editor";
import { Calendar } from "./Calendar";
import { Month } from "./Month";
import "./style.css";
import "./journal.css";
import { Me, MePanel, mePanel } from "./Me";
import { Medals } from "./Medals";
import { EditProfile, saveProfile } from "./Profile";
import "./me.css";
import { t, language, setLanguage } from "./language";
import {
  theme,
  setTheme,
  applyTheme,
  interfaceStyle,
  setStyle,
  applyStyle,
} from "./theme";
import { purge } from "../infra/db/local";
applyTheme();
applyStyle();
function App() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [lang, chooseLanguage] = useState(language);
  const [mode, chooseTheme] = useState(theme);
  const [style, chooseStyle] = useState(interfaceStyle);
  const panel = pathname === "/settings" ? mePanel(search) : undefined;
  const medalHall = panel === "medals";
  const profileEditor = panel === "profile";
  const standalone = medalHall || profileEditor;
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
  }, [pathname, panel]);
  const [editing, setEditing] = useState<string | null>(null);
  const [home, setHome] = useState(0);
  const data = useLiveQuery(async () => {
    try {
      return await backupDates();
    } catch {
      return null;
    }
  });
  const backup = useBackup(data, (prefs) => {
    saveProfile(prefs.profile);
    setLanguage(prefs.language);
    chooseLanguage(prefs.language);
    setTheme(prefs.theme);
    chooseTheme(prefs.theme);
    setStyle(prefs.style);
    chooseStyle(prefs.style);
    if (
      theme() !== prefs.theme ||
      interfaceStyle() !== prefs.style ||
      language() !== prefs.language
    )
      throw Error("Storage unavailable");
  });
  if (!page) return <Navigate to="/today" replace />;
  const [id, label] = page;
  const english = {
    today: "Today",
    calendar: "Calendar",
    review: "Review",
    settings: "Me",
  };
  const weeklyForm = id === "review" && new URLSearchParams(search).has("mode");
  const month = editing
    ? lang === "en"
      ? new Date(editing.slice(0, 7) + "-01T00:00:00Z").toLocaleDateString(
          "en",
          { month: "short", timeZone: "UTC" },
        ) +
        " " +
        editing.slice(0, 4)
      : editing.slice(0, 4) +
        t("年", " ") +
        Number(editing.slice(5, 7)) +
        t("月", " ")
    : null;
  function goHome() {
    if (!editing || editing === today) return;
    setHome((n) => n + 1);
    void navigate("/today");
  }
  const heading = (
    <h1
      className={
        weeklyForm || (id === "settings" && data && !panel) ? "sr-only" : ""
      }
      tabIndex={-1}
      ref={title}
    >
      {id === "today" ? (
        <button
          className="headHome"
          onClick={goHome}
          title={t("回到今天", "Back to today")}
        >
          {t(label, english[id])}
        </button>
      ) : (
        t(label, english[id])
      )}
      {id === "today" && month && <span className="headMonth">{month}</span>}
    </h1>
  );
  return (
    <div
      className={standalone ? "layout standaloneLayout" : "layout"}
      lang={lang === "en" ? "en" : "zh-CN"}
    >
      {!standalone && (
        <aside>
          <strong>LifeLog</strong>
          <nav aria-label={t("主导航", "Main navigation")}>
            {pages.map(([key, name, path]) => (
              <NavLink
                key={key}
                data-page={key}
                to={"/" + key}
                aria-describedby={
                  key === "settings" && backup.due ? "backup-due" : undefined
                }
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
                {key === "settings" && backup.due && (
                  <i className="navDot" aria-hidden="true" />
                )}
              </NavLink>
            ))}
          </nav>
          {backup.due && (
            <span id="backup-due" className="sr-only">
              {t("有备份提醒", "Backup reminder")}
            </span>
          )}
          <footer>
            {id === "today" && backup.button}
            {t(
              " 日记只保存在此浏览器 ",
              " Entries are stored in this browser ",
            )}
          </footer>
        </aside>
      )}
      <main
        className={
          standalone
            ? "settings standaloneMain" + (medalHall ? " medalMain" : "")
            : id
        }
      >
        <Status updates={updates}>
          {backup.notice}
          {id === "today" && backup.reminder}
        </Status>
        {!standalone &&
          (id === "today" ? <div className="head">{heading}</div> : heading)}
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
            key={search + "#" + home}
            initial={new URLSearchParams(search).get("day")}
            today={today}
            focus={new URLSearchParams(search).has("day")}
            onDay={setEditing}
          />
        ) : id === "settings" ? (
          panel === "medals" ? (
            <Medals />
          ) : profileEditor ? (
            <EditProfile titleRef={title} />
          ) : panel ? (
            <MePanel panel={panel} backup={backup} />
          ) : (
            <Me
              backup={backup}
              updates={updates}
              lang={lang}
              mode={mode}
              style={style}
              onLanguage={(value) => {
                setLanguage(value);
                chooseLanguage(value);
              }}
              onTheme={(value) => {
                setTheme(value);
                chooseTheme(value);
              }}
              onStyle={(value) => {
                setStyle(value);
                chooseStyle(value);
              }}
            />
          )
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
