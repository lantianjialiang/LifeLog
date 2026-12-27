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

export function wordFigure({
  original,
  summary,
}: ReturnType<typeof measure>): Figure {
  const format = new Intl.NumberFormat(locale());
  return {
    key: "words",
    value: t(
      `原文 ${compact(original)} 字`,
      `Entry ${compact(original)} chars`,
    ),
    label: t("字数详情", "Character counts"),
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

/** 明细最多显示三行，更多内容折叠在一行展开入口之后。 */
const PANEL_ROWS = 3;

export function Figures({ items }: { items: Figure[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const active = items.find((item) => item.key === open && item.rows.length);
  const isOpen = !!active && expanded === active.key;
  const canExpand = !!active && active.rows.length > PANEL_ROWS;
  const rows = !active
    ? []
    : isOpen
      ? active.rows
      : active.rows.slice(0, canExpand ? PANEL_ROWS - 1 : active.rows.length);
  const hidden = active && !isOpen ? active.rows.length - rows.length : 0;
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
              <b>{item.value}</b>
              <small>
                {item.label} <span aria-hidden="true">›</span>
              </small>
            </button>
          ) : (
            <div key={item.key} className="figure" data-key={item.key}>
              <b>{item.value}</b>
              <small>{item.label}</small>
            </div>
          ),
        )}
      </div>
      {active && (
        <div className="figurePanel">
          <div className={isOpen ? "figureList" : undefined}>
            {rows.map((row) =>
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
          {canExpand && (
            <button
              className="lineRow figureToggle"
              aria-expanded={isOpen}
              onClick={() => setExpanded(isOpen ? null : active.key)}
            >
              {isOpen
                ? t("收起", "Collapse")
                : t("还有 " + hidden + " 项", hidden + " more")}
              <span aria-hidden="true">{isOpen ? "⌃" : "›"}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function Next({
  title,
  rows,
  collapsed,
}: {
  title: string;
  rows: Row[];
  collapsed?: boolean;
}) {
  if (!rows.length) return null;
  const links = rows.map((row) => (
    <Link className="lineRow" key={row.key} to={row.to ?? "/today"}>
      {row.text}
      <span>{row.hint}</span>
    </Link>
  ));
  return collapsed ? (
    <details className="next">
      <summary>{title}</summary>
      {links}
    </details>
  ) : (
    <section className="next">
      <h3>{title}</h3>
      {links}
    </section>
  );
}
