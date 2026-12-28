import Markdown from "react-markdown";
import "./markdown.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { bodyOf, type Page } from "../infra/db/local";
import { t } from "./language";
import type { ComponentProps, MouseEvent } from "react";

type MarkdownPlugins = NonNullable<
  ComponentProps<typeof Markdown>["rehypePlugins"]
>;
type PositionedNode = {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  properties?: Record<string, unknown>;
  children?: PositionedNode[];
};

const sourcePositions: MarkdownPlugins = [
  () => (tree) => {
    function mark(node: PositionedNode) {
      if (node.type === "element" && node.properties && node.position) {
        node.properties.dataSourceStart = node.position.start.offset;
        node.properties.dataSourceEnd = node.position.end.offset;
      }
      node.children?.forEach(mark);
    }
    mark(tree);
  },
];

function sourceOffset(event: MouseEvent<HTMLDivElement>, markdown: string) {
  const { clientX, clientY, currentTarget, target } = event;
  const position = document.caretPositionFromPoint?.(clientX, clientY);
  const range = position
    ? null
    : document.caretRangeFromPoint?.(clientX, clientY);
  const node = position?.offsetNode ?? range?.startContainer;
  const offset = position?.offset ?? range?.startOffset ?? 0;
  const hit = node && currentTarget.contains(node) ? node : null;
  const element = (
    hit?.parentElement ?? (target instanceof Element ? target : null)
  )?.closest<HTMLElement>("[data-source-start]");
  if (!element || !currentTarget.contains(element)) return 0;
  const start = Number(element.dataset.sourceStart);
  const end = Number(element.dataset.sourceEnd);
  if (!hit || hit.nodeType !== Node.TEXT_NODE || !element.contains(hit))
    return start;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let cursor = start;
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const value = text.textContent ?? "";
    const match = markdown.indexOf(value, cursor);
    if (match >= cursor && match + value.length <= end) {
      if (text === hit) return match + offset;
      cursor = match + value.length;
    } else if (text === hit) {
      return Math.min(cursor + offset, end);
    }
  }
  return start;
}
export function sections(text: string) {
  return text
    .replace(/^```(?:markdown|md)?\s*$/gm, "")
    .split(/^#{1,4}\s+/m)
    .map((part, i) => {
      const lines = part.trim().split("\n");
      const title = i ? lines.shift()!.replaceAll("**", "").trim() : "";
      return { title, body: lines.join("\n").trim() };
    })
    .filter((x) => x.title || x.body);
}
export function linesOf(body: string) {
  return body
    .split("\n")
    .map((x) =>
      x
        .trim()
        .replace(/^(?:[-*>]|\d+[.、])\s+/, "")
        .replaceAll("**", ""),
    )
    .filter(Boolean);
}
export function tagsOf(text: string) {
  const body =
    sections(text).find((x) => x.title.startsWith("标签"))?.body ?? "";
  const list = [
    ...linesOf(body)
      .join(" ")
      .split(/[\s#，、,；;*`]+/),
    ...Array.from(
      text.matchAll(/(?:^|\n)[#*\s-]*标签[*：: ]+([^\n]+)/g),
      (m) => m[1]!,
    ).flatMap((x) => x.split(/[\s#，、,；;*]+/)),
    ...Array.from(text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu), (m) => m[1]!),
  ];
  return [...new Set(list.filter((t) => t && t.length <= 20))];
}
export function tagDays(days: Page[]) {
  const map = new Map<string, Page[]>();
  for (const page of days)
    if (!page.stale && page.summary.trim())
      for (const tag of tagsOf(page.summary)) {
        const list = map.get(tag);
        if (list) list.push(page);
        else map.set(tag, [page]);
      }
  return [...map].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
}

export function Themes({
  days,
  min = 1,
  limit = 10,
}: {
  days: Page[];
  min?: number;
  limit?: number;
}) {
  const [tag, pick] = useState<string | null>(null);
  const groups = tagDays(days)
    .filter(([, list]) => list.length >= min)
    .slice(0, limit);
  if (!groups.length) return null;
  const active = groups.find(([name]) => name === tag);
  return (
    <section className="themes">
      <h3>{t("主题", "Themes")}</h3>
      <div className="chips">
        {groups.map(([name, list]) => (
          <button
            key={name}
            aria-pressed={name === tag}
            onClick={() => pick(name === tag ? null : name)}
          >
            #{name}
            <small>{list.length}</small>
          </button>
        ))}
      </div>
      {active && (
        <div className="themeDays">
          {active[1].map((page) => (
            <Link
              className="lineRow"
              key={page.day}
              to={"/today?day=" + page.day}
            >
              {page.day} · {bodyOf(page).slice(0, 30)}
              <span>›</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
export function Chips({ items }: { items: string[] }) {
  return (
    <div className="chips">
      {items.map((item, i) => (
        <span key={i}>{item}</span>
      ))}
    </div>
  );
}
export function Reading({
  text,
  daily = false,
}: {
  text: string;
  daily?: boolean;
}) {
  return (
    <article className="reading">
      {sections(text).map(({ title, body }, i) => {
        const tags = daily && title.startsWith("标签");
        const hide =
          daily && i === 0 && /\d{1,2}月|\d{4}[-/.]|\d{8}|日期/.test(title);
        return (
          <div key={i}>
            {title && !hide && <h2>{tags ? t("标签", "Tags") : title}</h2>}
            {tags ? (
              <Chips items={tagsOf(text)} />
            ) : (
              linesOf(body).map((line, j) => <p key={j}>{line}</p>)
            )}
          </div>
        );
      })}
    </article>
  );
}

// Never fetch resources embedded in private entries or generated summaries.
export function JournalPreview({
  text,
  label,
  onEdit,
  className = "",
  disabled = false,
}: {
  text: string;
  label: string;
  onEdit: (offset: number) => void;
  className?: string;
  disabled?: boolean;
}) {
  const fence = /^\s*```(?:markdown|md)[^\S\n]*\n/i.exec(text);
  const hasFence = fence && /\n```\s*$/.test(text);
  const start = hasFence ? fence[0].length : 0;
  const markdown = hasFence ? text.slice(start).replace(/\n```\s*$/, "") : text;
  return (
    <div
      role="button"
      aria-label={label}
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      className={"reading journalPreview " + className}
      onClick={(e) => {
        if (!disabled && !window.getSelection()?.toString())
          onEdit(e.detail ? start + sourceOffset(e, markdown) : 0);
      }}
      onKeyDown={(e) => {
        if (!disabled && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onEdit(0);
        }
      }}
    >
      <Markdown
        rehypePlugins={sourcePositions}
        components={{
          img: ({ alt, node }) => (
            <span
              data-source-start={node?.position?.start.offset}
              data-source-end={node?.position?.end.offset}
            >
              {alt}
            </span>
          ),
          a: ({ children, node }) => (
            <span
              data-source-start={node?.position?.start.offset}
              data-source-end={node?.position?.end.offset}
            >
              {children}
            </span>
          ),
        }}
      >
        {markdown}
      </Markdown>
    </div>
  );
}
