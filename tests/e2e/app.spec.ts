import { test, expect } from "@playwright/test";
for (const width of [320, 1440])
  test("navigation " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/");

    for (const name of ["今日", "日历", "回顾", "设置"]) {
      const link = page.getByRole("link", { name });
      await link.focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });
for (const width of [390, 1280])
  test("selected days and prompts " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const selected = page.locator(".seven [aria-pressed=true]");
    await expect(selected).toHaveCSS("background-color", "rgb(47, 85, 151)");
    await page.getByText("平静", { exact: true }).click();
    await page.getByText("今天的小确幸").click();
    await expect(page.getByLabel("日记原文")).toHaveValue(
      "心情：平静\n今天的小确幸：",
    );
    await page.getByRole("link", { name: "日历" }).click();
    await expect(page.locator(".dates [aria-pressed=true]")).toHaveCSS(
      "background-color",
      "rgb(47, 85, 151)",
    );
    await page.getByLabel("上个月").click();
    await page.locator(".dates button").first().click();
    await expect(page.locator(".calDetail h2")).toContainText("月1日");
  });
