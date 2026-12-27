import { test, expect } from "@playwright/test";

for (const [style, theme, width] of [
  ["plain", "light", 390],
  ["colorful", "dark", 320],
] as const) {
  test("entry menu and nested actions " + style, async ({ page }) => {
    await page.addInitScript(
      ({ style, theme }) => {
        localStorage.setItem("lifelog-style", style);
        localStorage.setItem("lifelog-theme", theme);
      },
      { style, theme },
    );
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#/today?day=2024-02-29");
    await page.getByLabel("日记原文").fill("测试菜单与周记。");
    await expect(page.getByText("日记已保存")).toBeVisible();
    const checkMore = async () => {
      const menu = page.getByLabel("更多", { exact: true });
      await menu.click();
      await expect(
        page.getByRole("button", { name: "删除日记" }),
      ).toBeVisible();
      const trigger = (await menu.boundingBox())!;
      const icon = (await menu.locator("svg").boundingBox())!;
      expect(trigger.width).toBeGreaterThanOrEqual(44);
      expect(trigger.height).toBeGreaterThanOrEqual(44);
      expect(
        Math.abs(icon.x + icon.width / 2 - trigger.x - trigger.width / 2),
      ).toBeLessThan(1);
      expect(
        Math.abs(icon.y + icon.height / 2 - trigger.y - trigger.height / 2),
      ).toBeLessThan(1);
      await page.getByRole("button", { name: "删除日记" }).focus();
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
      await expect(page.locator("details.more[open]")).toHaveCount(0);
    };
    await checkMore();
    await page.getByRole("button", { name: "AI 总结" }).click();
    await checkMore();
    const actions = page.locator(".summaryOption");
    await expect(actions).toHaveCount(style === "plain" ? 2 : 1);
    await expect(page.getByText("粘贴已有总结")).toHaveCount(0);
    for (const action of await actions.all())
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.goto("/#/review?tab=week&week=2024-02-26");
    await page.getByRole("button", { name: "写周记", exact: true }).click();
    await page.getByLabel("周记正文").fill("这周换了一条路回家。");
    await page.getByRole("button", { name: /回顾/ }).click();
    await expect(page.locator(".reviewExcerpt")).toHaveText(
      "这周换了一条路回家。",
    );
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByLabel("更多", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "删除", exact: true }),
    ).toBeVisible();
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  });
}
