import "./review-look.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { bodyOf, type Page } from "../infra/db/local";
import { shiftDay } from "../domain/dates";
import { t, language, locale } from "./language";

export type Row = {
  key: string;
  text: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
};
export type Figure = { key: string; value: string; label: string; rows: Row[] };

export function compact(n: number) {
  if (n < 10000) return String(n);
  if (language() === "en") {
    return new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(n);
  }
  if (n >= 100000000) return Number((n / 100000000).toFixed(1)) + "亿";
  return Number((n / 10000).toFixed(1)) + "万";
}

export function chars(page: Page) {
  return Array.from(bodyOf(page)).length;
}

export function measure(days: Page[]) {
  const sorted = [...days].sort((a, b) => (a.day < b.day ? -1 : 1));
  let longest = 0,
    from = "",
    to = "",
    run = 0,
    last = 0,
    start = "",
    original = 0,
    summary = 0;
  for (const page of sorted) {
    const time = Date.parse(page.day);
    if (time - last === 86400000) run += 1;
    else {
      run = 1;
      start = page.day;
    }
    if (run > longest) {
      longest = run;
      from = start;
      to = page.day;
    }
    last = time;
    original += chars(page);
    summary += Array.from(page.summary).length;
  }
  return { longest, from, to, original, summary };
}

function topDays(days: Page[]): Row[] {
  return [...days]
    .sort((a, b) => chars(b) - chars(a) || (a.day < b.day ? 1 : -1))
    .slice(0, 3)
    .map((page) => ({
      key: page.day,
      text: page.day + " · " + compact(chars(page)) + t(" 字", " characters"),
      to: "/today?day=" + page.day,
    }));
}

export function wordFigure(
  { original, summary }: ReturnType<typeof measure>,
  days: Page[],
): Figure {
  const format = new Intl.NumberFormat(locale());
  return {
    key: "words",
    value: compact(original) + " · " + compact(summary),
    label: t("原文·整理稿", "Entry·draft"),
    rows: [
      {
        key: "entry-total",
        text: t("原文字数", "Original characters"),
        hint: format.format(original),
      },
      {
        key: "draft-total",
        text: t("整理稿字数", "AI draft characters"),
        hint: format.format(summary),
      },
      ...topDays(days),
    ],
  };
}

export function unrecorded(from: string, to: string, recorded: Set<string>) {
  const list: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1))
    if (!recorded.has(day)) list.push(day);
  return list;
}

export function streakRow(m: ReturnType<typeof measure>): Row {
  return {
    key: "streak",
    text: m.longest
      ? t(
          "最长连续 " + m.from + " – " + m.to,
          "Longest run " + m.from + " – " + m.to,
        )
      : t("暂无连续记录", "No consecutive days yet"),
    hint: m.longest ? t(m.longest + " 天", m.longest + " days") : "",
  };
}

function FigureIcon({ type }: { type: string }) {
  const path =
    type === "days"
      ? "M4 12l5 5L20 6"
      : type === "streak"
        ? "M12 2c0 5 7 7 7 13a7 7 0 0 1-14 0c0-3 1-5 3-7l3 3z"
        : "M4 20h4L20 8l-4-4L4 16z";
  return (
    <span className="figureIcon" aria-hidden>
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    </span>
  );
}
export function Figures({ items }: { items: Figure[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const active = items.find((item) => item.key === open && item.rows.length);
  return (
    <section className="figures">
      <div className="figureRow">
        {items.map((item) =>
          item.rows.length ? (
            <button
              key={item.key}
              className="figure"
              data-key={item.key}
              aria-expanded={open === item.key}
              onClick={() => setOpen(open === item.key ? null : item.key)}
            >
              <FigureIcon type={item.key} />
              <b>{item.value}</b>
              <small>{item.label} ›</small>
            </button>
          ) : (
            <div key={item.key} className="figure" data-key={item.key}>
              <FigureIcon type={item.key} />
              <b>{item.value}</b>
              <small>{item.label}</small>
            </div>
          ),
        )}
      </div>
      {active && (
        <div className="figurePanel">
          {active.rows.map((row) =>
            row.to ? (
              <Link className="lineRow" key={row.key} to={row.to}>
                {row.text}
                <span>{row.hint ?? "›"}</span>
              </Link>
            ) : row.onClick ? (
              <button className="lineRow" key={row.key} onClick={row.onClick}>
                {row.text}
                <span>{row.hint ?? "›"}</span>
              </button>
            ) : (
              <div className="lineRow" key={row.key}>
                {row.text}
                <span>{row.hint}</span>
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}

export function Next({ title, rows }: { title: string; rows: Row[] }) {
  if (!rows.length) return null;
  return (
    <section className="next">
      <h3>{title}</h3>
      {rows.map((row) => (
        <Link className="lineRow" key={row.key} to={row.to ?? "/today"}>
          {row.text}
          <span>{row.hint}</span>
        </Link>
      ))}
    </section>
  );
}
