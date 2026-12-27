import { Link } from "react-router-dom";
import { t } from "./language";
import { sections, linesOf } from "./Reading";

export function excerptOf(text: string) {
  return sections(text)
    .flatMap(({ body }) => linesOf(body))
    .join(" ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|`)(.+?)\1/g, "$2");
}

export function ReviewCard({
  title,
  editLabel,
  text,
  meta,
  onEdit,
}: {
  title: string;
  editLabel: string;
  text: string;
  meta: string;
  onEdit: () => void;
}) {
  const excerpt = excerptOf(text);
  return (
    <section className="summaryBlock reviewCard">
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label={editLabel} onClick={onEdit}>
          {t("编辑 ›", "Edit ›")}
        </button>
      </header>
      <p className="reviewExcerpt" onClick={onEdit}>
        {excerpt || text}
      </p>
      {meta && <small>{meta}</small>}
    </section>
  );
}

export async function copyMarkdown(
  text: string,
  onStatus: (status: string) => void,
) {
  try {
    await navigator.clipboard.writeText(text);
    onStatus(t("已复制", "Copied"));
  } catch {
    onStatus(
      t("复制失败，请手动复制。", "Copy failed. Select the text to copy it."),
    );
  }
}

export type ChildRow = {
  key: string;
  label: string;
  text?: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
};

/** 回顾页的下级总结一栏，按「全部 → 年 → 月 → 周 → 日」逐级展开。 */
export function ChildSummaries({
  title,
  rows,
}: {
  title: string;
  rows: ChildRow[];
}) {
  if (!rows.length) return null;
  return (
    <section className="summaryBlock childSummaries">
      <h2>{title}</h2>
      {rows.map((row) => {
        const content = (
          <>
            <span className="childLabel">{row.label}</span>
            <span className="childExcerpt">
              {row.text
                ? excerptOf(row.text)
                : (row.hint ?? t("尚未生成", "Not generated"))}
            </span>
            <span aria-hidden="true">›</span>
          </>
        );
        return row.to ? (
          <Link className="lineRow childRow" key={row.key} to={row.to}>
            {content}
          </Link>
        ) : row.onClick ? (
          <button
            className="lineRow childRow"
            key={row.key}
            onClick={row.onClick}
          >
            {content}
          </button>
        ) : (
          <div className="lineRow childRow" key={row.key}>
            {content}
          </div>
        );
      })}
    </section>
  );
}
