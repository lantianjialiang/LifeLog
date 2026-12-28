import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 402, height: 874 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: "block",
});

test("keyboard keeps navigation hidden while iOS pans to the end", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  const field = page.getByRole("textbox", { name: "日记原文" });
  const nav = page.getByRole("navigation", { name: "主导航" });
  await field.fill("这一段用来测试长文滚动。\n".repeat(100));
  await expect(nav).toBeVisible();
  async function viewport(top: number, height: number) {
    await page.evaluate(
      ({ top, height }) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, "height", {
          configurable: true,
          value: height,
        });
        Object.defineProperty(viewport, "offsetTop", {
          configurable: true,
          value: top,
        });
        viewport.dispatchEvent(new Event("resize"));
      },
      { top, height },
    );
  }
  await viewport(0, 420);
  await expect(nav).toBeHidden();
  await expect(page.locator(".mobileWeek")).toBeHidden();
  await field.evaluate((node: HTMLTextAreaElement) => {
    node.setSelectionRange(node.value.length, node.value.length);
    node.scrollTop = node.scrollHeight;
  });
  await viewport(360, 420);
  await expect
    .poll(async () => (await page.locator(".layout").boundingBox())?.y)
    .toBe(360);
  await expect(nav).toBeHidden();
  await expect
    .poll(async () => (await field.boundingBox())?.height)
    .toBeGreaterThan(300);
  await viewport(0, 874);
  await expect(nav).toBeVisible();
  await expect(page.locator(".mobileWeek")).toBeVisible();
});

test("tapping rendered Markdown in long drafts positions the caret in source", async ({
  page,
}) => {
  const marker = "中段落点在这里";
  const raw = [
    "```md",
    ...Array.from({ length: 30 }, (_, i) => "前文第 " + i + " 段\n"),
    "编辑这段的 **" + marker + "** 之后继续。\n",
    ...Array.from({ length: 30 }, (_, i) => "后文第 " + i + " 段\n"),
    "```",
  ].join("\n");
  await page.goto("/#/today?day=2024-02-29");
  const journal = page.getByRole("textbox", { name: "日记原文" });
  await journal.fill("用来测试编辑落点的日记");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.getByRole("button", { name: "AI 总结", exact: true }).tap();
  await page.getByRole("button", { name: "编辑总结内容" }).tap();
  const daily = page.getByRole("textbox", { name: "AI 总结" });
  await daily.fill(raw);
  await daily.blur();
  const weeklyPage = "/#/review?tab=week&week=2024-02-26";
  const monthlyPage = "/#/review?tab=month&month=2024-02";
  const preview = page
    .locator(".journalPreview strong")
    .filter({ hasText: marker });
  for (const [url, write, label] of [
    [null, "", "AI 总结"],
    [weeklyPage, "写周记", "周记正文"],
    [monthlyPage, "写月记", "月记正文"],
  ] as const) {
    const field = page.getByRole("textbox", { name: label });
    if (url) {
      await page.goto(url);
      await page.getByRole("button", { name: write, exact: true }).tap();
      await field.fill(raw);
      await field.blur();
    }
    await preview.tap();
    await expect(field).toBeFocused();
    const { selectionStart, scrollTop } = await field.evaluate(
      (node: HTMLTextAreaElement) => ({
        selectionStart: node.selectionStart,
        scrollTop: node.scrollTop,
      }),
    );
    expect(selectionStart).toBeGreaterThan(raw.indexOf(marker));
    expect(selectionStart).toBeLessThan(raw.indexOf(marker) + marker.length);
    expect(scrollTop).toBeGreaterThan(0);
  }
});
