import { type Page } from "../infra/db/local";
import { t } from "./language";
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
export function themes(days: Page[]) {
  const counts = new Map<string, number>();
  for (const page of days)
    if (!page.stale)
      for (const tag of tagsOf(page.summary))
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([tag, n]) =>
        tag + " · " + t(n + " 天", n + (n === 1 ? " day" : " days")),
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
          daily && i === 0 && /\d{1,2}月|\d{4}[-/.]|日期/.test(title);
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
