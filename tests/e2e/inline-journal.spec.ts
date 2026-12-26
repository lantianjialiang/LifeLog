import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
test("Markdown previews edit in place and persist across weekly, monthly and annual reviews", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("散步");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review?tab=week&week=2024-02-26");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  const entry = page.getByLabel("周记正文");
  const markdown =
    "## 散步\n\n**江边**\n\n- 风很轻\n- 月亮很亮\n\n![图](https://example.org/image)";
  await entry.fill(markdown);
  await entry.blur();
  const preview = page.locator(".weeklyBody");
  await expect(preview.locator("h2")).toHaveText("散步");
  await expect(preview.locator("li")).toHaveCount(2);
  await expect(preview.locator("img")).toHaveCount(0);
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await page.locator(".weekExcerpt strong").click();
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
  ] as const) {
    await page.goto("/#/review?tab=" + tab + "&month=2024-02");
    await page.getByRole("button", { name: label }).click();
    const text = page.getByRole("textbox", { name: label });
    await text.fill(markdown);
    await text.blur();
    const bold = page.locator(".periodText strong");
    await expect(bold).toHaveText("江边");
    await bold.click();
    await expect(text).toHaveValue(markdown);
    await text.fill("**再次编辑**");
    await text.blur();
    await expect(bold).toHaveText("再次编辑");
    await page.reload();
    await expect(bold).toHaveText("再次编辑");
  }
});
