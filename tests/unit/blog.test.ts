import { it, expect } from "vitest";
import {
  blogTitle,
  composeWeek,
  datesIn,
  draftBody,
  serializePost,
  stripFrontmatter,
} from "../../src/features/blog/post";

it("keeps the blog title format used by the daily series", () => {
  expect(blogTitle("2026-12-14", "2026-12-20")).toBe(
    "我的日常 -- 20261214 ~20261220",
  );
  expect(blogTitle("2026-12-21", "2026-12-21")).toBe("我的日常 -- 20261221");
});

it("reads day headings and strips the app-only sections", () => {
  const draft = `## 20261214

早上去了公司，开了两个会。

## 标签

会议、加班`;
  expect(datesIn(draft)).toEqual(["2026-12-14"]);
  expect(draftBody(draft)).toBe("早上去了公司，开了两个会。");
});

it("removes an existing front matter block", () => {
  expect(stripFrontmatter('---\ntitle: "x"\n---\n\n正文').trim()).toBe("正文");
});

it("composes a weekly post from daily drafts", () => {
  const post = composeWeek({
    days: [
      {
        day: "2026-12-21",
        summary: "## 20261221\n\n周一开了会。\n\n## 标签\n\n开会",
      },
      {
        day: "2026-12-22",
        summary: "## 20261222\n\n周二写了代码。\n\n## 标签\n\n代码",
      },
    ],
    note: "",
    from: "2026-12-21",
    to: "2026-12-27",
  });
  expect(post.title).toBe("我的日常 -- 20261221 ~20261222");
  expect(post.date).toBe("2026-12-22");
  expect(post.body).toContain("## 20261221");
  expect(post.body).toContain("周一开了会。");
  expect(post.body).not.toContain("标签");
  expect(post.tags).toContain("开会");
});

it("keeps a weekly journal that already has day headings", () => {
  const post = composeWeek({
    days: [],
    note: "## 20261221\n\n我自己写的。",
    from: "2026-12-21",
    to: "2026-12-27",
  });
  expect(post.body).toBe("## 20261221\n\n我自己写的。");
  expect(post.title).toBe("我的日常 -- 20261221");
});

it("falls back to the weekly journal when there are no drafts", () => {
  const post = composeWeek({
    days: [],
    note: "这一周写得不多。",
    from: "2026-12-21",
    to: "2026-12-27",
  });
  expect(post.body).toContain("## 20261227");
  expect(post.body).toContain("这一周写得不多。");
});

it("writes front matter the blog can read", () => {
  const text = serializePost({
    title: "我的日常 -- 20261214 ~20261220",
    date: "2026-12-20",
    createdAt: "2026-12-20T09:40:41.364Z",
    tags: ["日常"],
    featured: true,
    body: "## 20261214\n\n正文",
  });
  expect(text.startsWith("---\n")).toBe(true);
  expect(text).toContain('title: "我的日常 -- 20261214 ~20261220"');
  expect(text).toContain("date: 2026-12-20");
  expect(text).toContain('createdAt: "2026-12-20T09:40:41.364Z"');
  expect(text).toContain('tags: ["日常"]');
  expect(text).toContain("featured: true");
  expect(text.trimEnd().endsWith("## 20261214\n\n正文")).toBe(true);
});
