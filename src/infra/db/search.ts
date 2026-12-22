import { bodyOf, db, type Draft, type Page } from "./local";

export type Source = "日期" | "原文" | "AI 总结" | "草稿";
export type Hit = { day: string; source: Source; snippet: string };
const sourceOrder: Record<Source, number> = {
  日期: 0,
  原文: 1,
  "AI 总结": 2,
  草稿: 3,
};

export function literal(query: string) {
  return new RegExp(
    query.normalize().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "iu",
  );
}

function excerpt(text: string, match: RegExpExecArray | null) {
  const index = match?.index ?? 0;
  let start = Math.max(0, index - 36);
  let end = Math.min(text.length, index + (match?.[0].length ?? 0) + 64);
  if (start && /[\uDC00-\uDFFF]/.test(text.charAt(start))) start--;
  if (/[\uDC00-\uDFFF]/.test(text.charAt(end))) end++;
  return (
    (start ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "")
  );
}

function contentHits(
  day: string,
  body: string,
  summary: string,
  draft: string,
  pattern: RegExp,
) {
  const hits: Hit[] = [];
  if (pattern.test(day)) {
    const preview = body || summary || draft;
    hits.push({
      day,
      source: "日期",
      snippet: preview ? excerpt(preview.normalize(), null) : "",
    });
  }
  for (const [source, raw] of [
    ["原文", body],
    ["AI 总结", summary],
    ["草稿", draft],
  ] as const) {
    if (!raw) continue;
    const text = raw.normalize();
    const match = pattern.exec(text);
    if (match) hits.push({ day, source, snippet: excerpt(text, match) });
  }
  return hits;
}

export async function searchPages(query: string, signal: AbortSignal) {
  const empty = { hits: [] as Hit[], days: 0 };
  if (!query.trim() || signal.aborted) return empty;
  const pattern = literal(query);
  const hits: Hit[] = [];

  let cursor: string | undefined;
  while (!signal.aborted) {
    const pageBatch: Page[] = await (
      cursor
        ? db.pages.where("day").below(cursor).reverse()
        : db.pages.orderBy("day").reverse()
    )
      .limit(200)
      .toArray();
    if (signal.aborted) return empty;
    for (const page of pageBatch) {
      const body = bodyOf(page);
      const draft = await db.drafts.get(page.day);
      const draftText =
        draft && draft.text && draft.text !== body ? draft.text : "";
      if (!body && !page.summary && !draftText) continue;
      hits.push(
        ...contentHits(page.day, body, page.summary, draftText, pattern),
      );
    }
    if (pageBatch.length < 200) break;
    cursor = pageBatch[pageBatch.length - 1]!.day;
  }

  cursor = undefined;
  while (!signal.aborted) {
    const draftBatch: Draft[] = await (
      cursor
        ? db.drafts.where("day").below(cursor).reverse()
        : db.drafts.orderBy("day").reverse()
    )
      .limit(200)
      .toArray();
    if (signal.aborted) return empty;
    for (const draft of draftBatch) {
      const page = await db.pages.get(draft.day);
      if (page || !draft.text) continue;
      const text = draft.text;
      if (!pattern.test(draft.day) && !pattern.exec(text.normalize())) continue;
      hits.push(...contentHits(draft.day, "", "", text, pattern));
    }
    if (draftBatch.length < 200) break;
    cursor = draftBatch[draftBatch.length - 1]!.day;
  }

  if (signal.aborted) return empty;
  hits.sort((a, b) =>
    a.day === b.day
      ? sourceOrder[a.source] - sourceOrder[b.source]
      : b.day.localeCompare(a.day),
  );
  return { hits, days: new Set(hits.map((hit) => hit.day)).size };
}
