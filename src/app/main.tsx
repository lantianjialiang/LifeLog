import { Status } from "./Status";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  HashRouter,
  NavLink,
  Link,
  useLocation,
  Navigate,
} from "react-router-dom";
import { stamp, range } from "../domain/dates";
import "./style.css";
const pages = [
  [
    "today",
    "今日",
    "还没有记录",
    "M4 5h10M4 11h6M4 17h4M10 20l1-4L20 7l3 3-9 9z",
  ],
  [
    "calendar",
    "日历",
    "这个月还没有记录",
    "M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M8 15h2",
  ],
  [
    "review",
    "回顾",
    "还没有可回顾的内容",
    "M3 4q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1zM12 5v15",
  ],
  [
    "settings",
    "设置",
    "AI 和 GitHub 均未配置",
    "M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z",
  ],
] as const;
function useDay() {
  const [day, set] = useState(() => stamp(new Date()).day);
  useEffect(() => {
    const tick = () => set(stamp(new Date()).day);
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return day;
}
function App() {
  const { pathname } = useLocation();
  const title = useRef<HTMLHeadingElement>(null);
  const day = useDay();
  const current = pages.find(([id]) => "/" + id === pathname);
  const locked = pathname === "/locked";
  useEffect(() => {
    title.current?.focus();
  }, [pathname]);
  if (!current && !locked && pathname !== "/vault")
    return <Navigate to="/vault" replace />;
  const label = current?.[1] ?? (locked ? "页面已隐藏" : "欢迎使用 LifeLog");
  return (
    <div className={current ? "layout" : "intro"}>
      {current && (
        <aside>
          <strong>LifeLog</strong>
          <nav aria-label="主导航">
            {pages.map(([id, name, , path]) => (
              <NavLink key={id} to={"/" + id}>
                <svg aria-hidden viewBox="0 0 24 24">
                  <path d={path} />
                </svg>
                {name}
              </NavLink>
            ))}
          </nav>
        </aside>
      )}
      <main>
        <Status />
        <small>{current ? "LifeLog  /  开发演示" : "LifeLog"}</small>
        <h1 tabIndex={-1} ref={title}>
          {label}
        </h1>
        {current ? (
          <>
            <p>
              {pathname === "/today"
                ? day
                : pathname === "/calendar"
                  ? day.slice(0, 7)
                  : pathname === "/review"
                    ? "本周 · " +
                      range(day, "week").from +
                      " 至 " +
                      range(day, "week").to
                    : "服务连接"}
            </p>
            <section>
              <h2>{current[2]}</h2>
              <p>当前仅供浏览，无法保存私人内容。</p>
            </section>
            {pathname === "/settings" && <Link to="/locked">隐藏页面</Link>}
          </>
        ) : (
          <>
            <p>
              {locked
                ? "此演示没有口令保护。"
                : "这里可以浏览日记、日历和回顾的页面布局。未启用存储和加密，请勿输入私人信息。"}
            </p>
            <Link to="/today">{locked ? "返回演示" : "进入演示"}</Link>
          </>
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
