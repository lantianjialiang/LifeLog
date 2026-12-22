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
