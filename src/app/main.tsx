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
import { Medals, useWritingStats } from "./Medals";
import { MedalUnlockNotice } from "./MedalUnlockNotice";
import { EditProfile, saveProfile } from "./Profile";
import "./me.css";
import "./review-draft.css";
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
import { startAutoSync } from "../infra/sync/engine";
import { startAutoBackup } from "./autoBackup";
import { ErrorBoundary } from "./ErrorBoundary";
applyTheme();
applyStyle();

/** 挂载成功后告诉 index.html 的看门狗脚本：应用已经起来了。 */
function Boot() {
  useEffect(() => {
    (window as unknown as { __lifelogBoot?: () => void }).__lifelogBoot?.();
  }, []);
  return null;
}

function App() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [lang, chooseLanguage] = useState(language);
  const [mode, chooseTheme] = useState(theme);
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
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let restingHeight = window.innerHeight;
    let width = window.innerWidth;
    const measure = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      const apply = () => {
        if (width !== window.innerWidth) {
          width = window.innerWidth;
          restingHeight = window.innerHeight;
        }
        const typing = document.activeElement?.matches(
          "textarea, input:not([type=date]), [contenteditable=true]",
        );
        if (!typing) restingHeight = window.innerHeight;
        // On iOS, moving the caret can pan the viewport without closing the keyboard.
        const keyboard =
          viewport.scale === 1 &&
          Math.max(restingHeight, window.innerHeight) - viewport.height > 120;
        document.documentElement.style.setProperty(
          "--available-height",
          viewport.height + "px",
        );
        document.documentElement.style.setProperty(
          "--app-top",
          viewport.offsetTop + "px",
        );
        document.documentElement.dataset.keyboard = keyboard
          ? "open"
          : "closed";
        if (keyboard && width <= 880) {
          const field = document.activeElement;
          if (
            field instanceof HTMLElement &&
            field.matches(
              "main :is(.syncFields, .photoEditor) :is(input:not([type=file]), textarea)",
            )
          ) {
            const scroll = field.closest("main")!;
            const { top, bottom } = scroll.getBoundingClientRect();
            const rect = field.getBoundingClientRect();
            const margin = 12;
            if (
              rect.height > bottom - top - margin * 2 ||
              rect.top < top + margin
            )
              scroll.scrollTop += rect.top - top - margin;
            else if (rect.bottom > bottom - margin)
              scroll.scrollTop += rect.bottom - bottom + margin;
          }
        }
      };
      frame = requestAnimationFrame(apply);
      timer = setTimeout(apply, 300);
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    window.addEventListener("resize", measure);
    document.addEventListener("focusin", measure);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      document.removeEventListener("focusin", measure);
      document.documentElement.style.removeProperty("--available-height");
      document.documentElement.style.removeProperty("--app-top");
      delete document.documentElement.dataset.keyboard;
    };
  }, []);
  const updates = useUpdates();
  useEffect(() => startAutoSync(), []);
  useEffect(() => startAutoBackup(), []);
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
  const data = useLiveQuery(async () => {
    try {
      return await backupDates();
    } catch {
      return null;
    }
  });
  const stats = useWritingStats();
  const backup = useBackup(data, (prefs) => {
    saveProfile(prefs.profile);
    setLanguage(prefs.language);
    chooseLanguage(prefs.language);
    setTheme(prefs.theme);
    chooseTheme(prefs.theme);
    setStyle(prefs.style);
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
  const reviewForm = id === "review" && new URLSearchParams(search).has("mode");
  const homePage =
    (id === "today" && !new URLSearchParams(search).has("summary")) ||
    id === "calendar" ||
    (id === "review" && !reviewForm) ||
    (id === "settings" && !panel);
  const heading = (
    <h1
      className={
        reviewForm || (id === "settings" && data && !panel) ? "sr-only" : ""
      }
      tabIndex={-1}
      ref={title}
    >
      {t(label, english[id])}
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
              " 日记保存在此浏览器，可选同步到 GitHub ",
              " Entries live in this browser, optionally synced to GitHub ",
            )}
          </footer>
        </aside>
      )}
      <main
        className={
          standalone
            ? "settings standaloneMain" + (medalHall ? " medalMain" : "")
            : id + (homePage ? " homePage" : "")
        }
      >
        <Status updates={updates}>
          {backup.notice}
          {id === "today" && backup.reminder}
          <MedalUnlockNotice medals={data ? stats?.medals : undefined} />
        </Status>
        {!standalone &&
          (id === "today" ? (
            <div className="sr-only todayTitle">{heading}</div>
          ) : (
            heading
          ))}
        {!data ? (
          <div role={data === null ? "alert" : "status"}>
            <p>
              {data === undefined
                ? t(" 正在打开本地日记… ", " Opening your diary… ")
                : t(
                    " 无法打开浏览器存储，请检查可用空间和站点权限。 ",
                    " Cannot open browser storage. Check disk space and site permissions. ",
                  )}
            </p>
            <a href="./recovery.html">
              {t("紧急导出日记", "Emergency diary export")}
            </a>
          </div>
        ) : id === "today" ? (
          <Editor
            key={search}
            initial={new URLSearchParams(search).get("day")}
            today={today}
            focus={
              new URLSearchParams(search).has("day") &&
              !new URLSearchParams(search).has("memory")
            }
          />
        ) : id === "settings" ? (
          panel === "medals" ? (
            <Medals stats={stats} />
          ) : profileEditor ? (
            <EditProfile titleRef={title} />
          ) : panel ? (
            <MePanel panel={panel} backup={backup} />
          ) : (
            <Me
              backup={backup}
              updates={updates}
              mode={mode}
              stats={stats}
              onTheme={(value) => {
                setTheme(value);
                chooseTheme(value);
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
// 先渲染再恢复密钥：密钥读不出来或卡住，都不能让页面停在空白。
void restoreKey().catch(() => undefined);
createRoot(document.getElementById("root")!).render(
  <HashRouter useTransitions={false}>
    <ErrorBoundary>
      <App />
      <Boot />
    </ErrorBoundary>
  </HashRouter>,
);
