export type BlogDay = {
  day: string;
  summary: string;
};

export type Composed = {
  title: string;
  date: string;
  body: string;
  tags: string[];
  from: string;
  to: string;
};

const compact = (day: string) => day.replaceAll("-", "");

/** 博客里「我的日常」系列文章的标题格式。 */
export function blogTitle(from: string, to: string) {
  const start = compact(from);
  const end = compact(to);
  return start === end
    ? "我的日常 -- " + start
    : "我的日常 -- " + start + " ~" + end;
}

export function stripFrontmatter(text: string) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/^---\n[\s\S]*?\n---\n?/, "")
    .trim();
}

/** 整理稿里的小标题和标签只服务于应用，导出成博客时要去掉。 */
export function draftBody(summary: string) {
  return stripFrontmatter(summary)
    .replace(/^#{1,4}\s+\d{8}[^\n]*\n?/, "")
    .replace(/\n#{1,4}\s*标签[^\n]*\n[\s\S]*$/, "")
    .trim();
}

export function datesIn(text: string) {
  return [...text.matchAll(/^#{1,4}\s+(\d{4})(\d{2})(\d{2})\s*$/gm)].map(
    (m) => `${m[1]}-${m[2]}-${m[3]}`,
  );
}

export function hasDayHeading(text: string) {
  return datesIn(text).length > 0;
}

export function collectTags(days: BlogDay[]) {
  const found = new Set<string>();
  for (const day of days)
    for (const match of day.summary.matchAll(/标签[：:]?\s*([^\n]+)/g))
      for (const tag of match[1]!.split(/[\s#，、,；;*]+/))
        if (tag && tag.length <= 20) found.add(tag);
  return [...found].slice(0, 6);
}

/**
 * 把一周的内容整理成一篇博客文章。
 * 周记正文已经有日期小节就直接用；否则用每天的整理稿拼；再不行就把周记放在最后一天。
 */
export function composeWeek(opts: {
  days: BlogDay[];
  note: string;
  from: string;
  to: string;
}): Composed {
  const note = stripFrontmatter(opts.note);
  const usable = opts.days.filter((d) => d.summary.trim());
  const headings = note ? datesIn(note) : [];

  let body = "";
  if (note && headings.length) {
    body = note;
  } else if (usable.length) {
    body = usable
      .map((day) => {
        const text = draftBody(day.summary);
        return text ? "## " + compact(day.day) + "\n\n" + text : "";
      })
      .filter(Boolean)
      .join("\n\n");
  } else if (note) {
    body = "## " + compact(opts.to) + "\n\n" + note;
  }

  const span = headings.length
    ? headings
    : usable.length
      ? usable.map((d) => d.day)
      : [];
  const from = span.length ? span[0]! : opts.from;
  const to = span.length ? span.at(-1)! : opts.to;

  return {
    title: blogTitle(from, to),
    date: to,
    body,
    tags: collectTags(usable),
    from,
    to,
  };
}

/** 与博客 content/writing 的 front matter 格式保持一致。 */
export function serializePost(post: {
  title: string;
  date: string;
  createdAt?: string;
  tags: string[];
  featured?: boolean;
  body: string;
}) {
  return [
    "---",
    "title: " + JSON.stringify(post.title),
    "date: " + post.date,
    ...(post.createdAt ? ["createdAt: " + JSON.stringify(post.createdAt)] : []),
    "tags: " + JSON.stringify(post.tags),
    ...(post.featured ? ["featured: true"] : []),
    "---",
    "",
    post.body.trim(),
    "",
  ].join("\n");
}
