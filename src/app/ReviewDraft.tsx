import { t } from "./language";
import { sections, linesOf } from "./Reading";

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
  const excerpt = sections(text)
    .flatMap(({ body }) => linesOf(body))
    .join(" ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|`)(.+?)\1/g, "$2");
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

export function CopyMarkdown({
  text,
  onStatus,
}: {
  text: string;
  onStatus: (status: string) => void;
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      onStatus(t("已复制 Markdown", "Markdown copied"));
    } catch {
      onStatus(
        t("复制失败，请手动复制。", "Copy failed. Select the text to copy it."),
      );
    }
  }
  return (
    <button type="button" disabled={!text.trim()} onClick={() => void copy()}>
      {t("复制 Markdown", "Copy Markdown")}
    </button>
  );
}
