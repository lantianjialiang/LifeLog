import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
test("All four reviews open full editors, copy Markdown and persist edits", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      value: async (text: string) => sessionStorage.setItem("copied", text),
    });
  });
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("散步");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review?tab=week&week=2024-02-26");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  const entry = page.getByRole("textbox", { name: "周记正文" });
  const markdown =
    "## 散步\n\n**江边**\n\n- 风很轻\n- 月亮很亮\n\n![图](https://example.org/image)";
  await entry.fill(markdown);
  await entry.blur();
  const preview = page.locator(".weeklyBody");
  await expect(preview.locator("strong")).toHaveText("江边");
  await page.getByLabel("更多", { exact: true }).click();
  await page.getByRole("button", { name: "复制", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("copied")))
    .toBe(markdown);
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  const excerpt = page.locator(".reviewExcerpt");
  await expect(excerpt).toContainText("江边");
  await expect(excerpt).toHaveCSS("-webkit-line-clamp", "3");
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await preview.click();
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue(markdown);
  await entry.fill("**修改周记**");
  await entry.blur();
  await expect(preview.locator("strong")).toHaveText("修改周记");
  await page.reload();
  await expect(preview.locator("strong")).toHaveText("修改周记");
  for (const [tab, label] of [
    ["month", "月记正文"],
    ["year", "年记正文"],
    ["all", "全部总结正文"],
  ] as const) {
    await page.goto("/#/review?tab=" + tab + "&month=2024-02");
    const title = label.replace("正文", "");
    await page.getByRole("button", { name: "写" + title }).click();
    await expect(page).toHaveURL(/mode=write/);
    const text = page.getByRole("textbox", { name: label });
    await text.fill(markdown);
    await text.blur();
    const bold = page.locator(".periodText strong");
    await expect(bold).toHaveText("江边");
    await page.evaluate(() => sessionStorage.removeItem("copied"));
    await page.getByLabel("更多", { exact: true }).click();
    await page.getByRole("button", { name: "复制", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied")))
      .toBe(markdown);
    await bold.click();
    await expect(text).toHaveValue(markdown);
    await text.fill("**再次编辑**");
    await text.blur();
    await expect(bold).toHaveText("再次编辑");
    await page.reload();
    await expect(bold).toHaveText("再次编辑");
    await bold.click();
    const longText = ("江边散步。".repeat(45) + "\n\n").repeat(30);
    await text.fill(longText);
    await text.blur();
    await expect(page.locator(".reviewDraftCount")).toBeVisible();
    await expect(page.getByLabel("更多", { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.getByRole("button", { name: "‹ 回顾" }).click();
    await expect(page.locator(".reviewExcerpt")).toHaveCSS(
      "-webkit-line-clamp",
      "3",
    );
    await page.getByRole("button", { name: "编辑" + title }).click();
    await page.getByRole("button", { name: label }).click();
    await expect(text).toHaveValue(longText);
    await text.fill("删除时正在修改");
    await page.getByLabel("更多", { exact: true }).click();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "删除", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "写" + title }),
    ).toBeVisible();
    await page.reload();
    await expect(page.locator(".reviewCard")).toHaveCount(0);
  }
});
