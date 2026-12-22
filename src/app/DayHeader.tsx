import { range } from "../domain/dates";
import type { Page } from "../infra/db/local";
function Landscape() {
  return (
    <svg
      className="land"
      viewBox="0 0 480 160"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#dce9f5" />
          <stop offset="1" stopColor="#fff5e6" />
        </linearGradient>
        <linearGradient id="mist">
          <stop stopColor="var(--mist)" />
          <stop offset="1" stopColor="var(--mist)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill="url(#sky)" d="M0 0H480V160H0Z" />
      <circle cx="337" cy="67" r="32" fill="#ffb87c" />
      <path
        fill="#c0d3e4"
        d="M0 130L127 85L168 91L220 69L255 81L283 79L333 103L394 76L436 87L480 69V160H0Z"
      />
      <path
        fill="#91b1cd"
        d="M0 139L109 102L177 112L232 91L278 103L330 112L383 103L447 79L480 84V160H0Z"
      />
      <path
        fill="#6287ac"
        d="M0 133Q92 89 154 104T287 121Q333 126 395 109T480 103V160H0Z"
      />
      <path fill="#c8deed" d="M0 122H480V160H0Z" />
      <path
        stroke="#fff5df"
        strokeWidth="2"
        strokeLinecap="round"
        d="M310 126h46m-32 5h45m-61 6h38m-16 6h22m-68-13h19"
      />
      <path
        fill="#385e85"
        d="M480 107Q451 103 409 132L367 140L471 145L480 160ZM0 117L180 113L274 134L169 141L248 160H0Z"
      />
      {[404, 417, 424, 436, 449, 455, 468, 478].map((x, i) => (
        <path
          key={x}
          transform={
            "translate(" +
            x +
            " " +
            (136 - i * 2) +
            ") scale(" +
            (0.45 + i * 0.11 + (i % 3) * 0.2) +
            ")"
          }
          fill="#36597a"
          d="M0 -41L-7 -20H-4L-10 -8H-6L-12 0H12L6 -8H10L4 -20H7Z"
        />
      ))}
      <path
        fill="none"
        stroke="#456684"
        strokeWidth="1.7"
        strokeLinecap="round"
        d="M243 49q7 -1 11 5q2 -7 10 -9m9 -12q5 0 8 4q2 -5 8 -6"
      />
      <path fill="url(#mist)" d="M0 0H268V160H0Z" />
    </svg>
  );
}
function shift(day: string, delta: number) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
export function DayHeader({
  day,
  set,
  today,
  pages,
}: {
  day: string;
  set: (day: string) => void;
  today: string;
  pages: Page[];
}) {
  const start = range(day, "week").from;
  const recorded = new Set(
    pages.filter((p) => p.entries.length).map((p) => p.day),
  );
  return (
    <>
      <div className="hero">
        <Landscape />
        <div className="dateTitle">
          <label>
            {new Date(day).toLocaleDateString("zh-CN", {
              timeZone: "UTC",
              year: "numeric",
              month: "long",
              day: "numeric",
            })}
            <span>⌄</span>
            <input
              aria-label="日记日期"
              type="date"
              value={day}
              onChange={(e) => {
                if (/^\d{4}-\d\d-\d\d$/.test(e.target.value))
                  set(e.target.value);
              }}
            />
          </label>
          <h2>{day === today ? "今天过得怎么样？" : "这一天的故事"}</h2>
          {day !== today && (
            <button onClick={() => set(today)}>回到今天</button>
          )}
        </div>
      </div>
      <div className="week">
        <button aria-label="上一周" onClick={() => set(shift(day, -7))}>
          ‹
        </button>
        {[..."一二三四五六日"].map((w, i) => {
          const d = shift(start, i);
          return (
            <button
              aria-label={d}
              aria-pressed={day === d}
              className={recorded.has(d) ? "has" : ""}
              key={w}
              onClick={() => set(d)}
            >
              <span>{w}</span>
              {Number(d.slice(-2))}
            </button>
          );
        })}
        <button aria-label="下一周" onClick={() => set(shift(day, 7))}>
          ›
        </button>
      </div>
    </>
  );
}
