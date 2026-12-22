import { Model } from "./Model";
import { Backup } from "./Backup";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import {
  HashRouter,
  NavLink,
  Navigate,
  useLocation,
  Link,
} from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Status } from "./Status";
import { pages } from "./pages";
import { stamp, range } from "../domain/dates";
import { db, type Page } from "../infra/db/local";
import { Editor } from "./Editor";
import "./style.css";
function Browse({
  records,
  today,
  review,
}: {
  records: Page[];
  today: string;
  review: boolean;
}) {
  const [q, query] = useState("");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [limit, more] = useState(30);
  const days = records.filter((p) => p.entries.length || p.summary);
  const result = days.filter((p) =>
    review
      ? p.day < today && p.day.slice(5) === today.slice(5)
      : q
        ? [p.day, p.summary, ...p.entries.map((e) => e.text)].some((t) =>
            t.normalize().toLowerCase().includes(q.normalize().toLowerCase()),
          )
        : p.day.startsWith(month),
  );
  const first = month + "-01";
  return (
    <>
      {review ? (
        <h2>历史上的今天 · {today.slice(5)}</h2>
      ) : (
        <>
          <input
            type="search"
            aria-label="搜索全部日记"
            placeholder="搜索全部日记和总结"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          {!q && (
            <>
              <input
                type="month"
                aria-label="月份"
                value={month}
                onChange={(e) => {
                  if (/^\d{4}-\d\d$/.test(e.target.value))
                    setMonth(e.target.value);
                }}
              />
              <div className="grid7">
                {[..."一二三四五六日"].map((w) => (
                  <span key={w}>{w}</span>
                ))}
                {Array.from(
                  { length: Number(range(first, "month").to.slice(-2)) },
                  (_, i) => {
                    const day = month + "-" + String(i + 1).padStart(2, "0");
                    return (
                      <Link
                        key={day}
                        aria-label={day}
                        style={
                          i
                            ? {}
                            : {
                                gridColumnStart:
                                  new Date(first).getUTCDay() || 7,
                              }
                        }
                        className={
                          days.some((d) => d.day === day) ? "marked" : ""
                        }
                        to={"/today?day=" + day}
                      >
                        {i + 1}
                      </Link>
                    );
                  },
                )}
              </div>
            </>
          )}
        </>
      )}
      {!result.length && (
        <p>{review ? "往年的这一天还没有记录。" : "没有找到日记。"}</p>
      )}
      {result.slice(0, limit).map((p) => (
        <Link className="row" key={p.day} to={"/today?day=" + p.day}>
          <b>{p.day}</b>
          {((!p.stale && p.summary) || p.entries[0]?.text || p.summary).slice(
            0,
            100,
          )}
        </Link>
      ))}
      {limit < result.length && (
        <button onClick={() => more(limit + 30)}>更多记录</button>
      )}
    </>
  );
}
function App() {
  const { pathname, search } = useLocation();
  const page = pages.find(([id]) => pathname === "/" + id);
  const title = useRef<HTMLHeadingElement>(null);
  const [today, setToday] = useState(() => stamp(new Date()).day);
  useEffect(() => {
    const t = setInterval(() => setToday(stamp(new Date()).day), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => title.current?.focus(), [pathname]);
  const data = useLiveQuery(async () => {
    try {
      return await db.pages.reverse().toArray();
    } catch {
      return null;
    }
  });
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
              {name}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main>
        <Status />
        <small>LifeLog / 本地日记</small>
        <h1 tabIndex={-1} ref={title}>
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
          />
        ) : id === "settings" ? (
          <>
            <Model />
            <Backup pages={data} />
            <h2>本地存储</h2>
            <p>
              日记仅保存在此浏览器中，任何能访问本机配置的人都可阅读。清理站点数据会丢失记录，请定期备份。
            </p>
          </>
        ) : (
          <Browse records={data} today={today} review={id === "review"} />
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
