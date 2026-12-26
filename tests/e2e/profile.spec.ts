import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 320, height: 780 } });
test("nickname validation and local persistence, medal wall and detail navigation", async ({
  page,
}) => {
  await page.goto("/#/settings");
  const edit = page.getByRole("link", { name: "编辑个人资料" });
  await edit.click();
  const field = page.getByLabel("昵称", { exact: true });
  await field.fill("    ");
  const save = page.getByRole("button", { name: "保存", exact: true });
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  const photo = page.locator('input[type="file"]');
  await photo.setInputFiles("public/icon-192.png");
  const preview = page.getByAltText("头像预览");
  await expect(preview).toHaveAttribute("src", /^data:image/);
  await field.fill("  小蓝  ");
  await save.click();
  await page.reload();
  await expect(page.getByText("小蓝", { exact: true })).toBeVisible();
  await edit.click();
  await expect(preview).toHaveAttribute("src", /^data:image/);
  await page.getByText("恢复默认头像", { exact: true }).click();
  await expect(preview).not.toHaveAttribute("src", /^data:image/);
  await field.fill("放弃");
  await page.getByRole("link", { name: "取消", exact: true }).click();
  await expect(page.getByText("小蓝", { exact: true })).toBeVisible();
  await expect(page.locator(".medalLink")).toHaveText("0");
  await expect(page.locator(".meProfile img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  await expect(page.locator(".copyright")).not.toContainText("@");
  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("你好");
  await expect(page.locator(".statusBar")).toContainText("已自动保存");
  await page.goto("/#/settings");
  await page.locator(".medalLink").click();
  await expect(page.locator(".medalGrid a")).toHaveCount(24);
  await page.getByText("千日长卷", { exact: true }).scrollIntoViewIfNeeded();
  await page.getByText("千日长卷", { exact: true }).click();
  await expect(page.locator(".medalDetail")).toContainText("1/1000");
  await page.locator(".medalBack").click();
  await expect(page.getByText("千日长卷", { exact: true })).toBeInViewport();
  await page.getByText("初见", { exact: true }).click();
  await expect(page.locator(".medalDetail")).toContainText("2026年12月23日");
  await page.locator(".medalBack").click();
  await page.getByText("七日之约", { exact: true }).click();
  await expect(page.locator(".medalDetail")).toContainText("1/7");
  await expect(page.locator(".medalDetail progress")).toHaveAttribute(
    "value",
    "1",
  );
  await page.goBack();
  await page.locator(".medalBack").click();
  await expect(page.locator(".meHome")).toBeVisible();
});
test("equal compact review cards with real five-digit totals", async ({
  page,
}) => {
  await page.goto("/#/today");
  await page.getByLabel("日记原文").fill("字".repeat(12345));
  await expect(page.locator(".statusBar")).toContainText("已自动保存");
  await page.goto("/#/review");
  const heights = [];
  for (const tab of ["周", "月", "年", "全部"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    const counts = page.locator('.figure[data-key="words"]');
    await expect(counts).toContainText("1.2万");
    for (const el of await page.locator(".figure").all()) {
      await expect(el).toHaveCSS("align-items", "center");
      await expect(el).toHaveCSS("text-align", "center");
    }
    heights.push((await page.locator(".figures").boundingBox())!.height);
    expect(
      await counts.locator("b").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    await counts.click();
    await expect(page.locator(".figurePanel")).toContainText("12,345");
    await counts.click();
  }
  expect(Math.max(...heights)).toBeLessThanOrEqual(104);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
});

test("all five prompt reset buttons have breathing room", async ({ page }) => {
  await page.goto("/#/settings?panel=model");
  await page.getByText(/高级设置/).click();
  const fields = page.locator(".model details textarea");
  await expect(fields).toHaveCount(5);
  for (const input of await fields.all()) {
    expect(
      await input.evaluate(
        (el) =>
          el.closest("label")!.nextElementSibling!.getBoundingClientRect().top -
          el.getBoundingClientRect().bottom,
      ),
    ).toBeGreaterThanOrEqual(10);
  }
});

test("today title returns to today's date after using the month picker", async ({
  page,
}) => {
  await page.goto("/#/today");
  const date = page.getByLabel("日记日期");
  const current = await date.inputValue();
  await date.fill("2024-02-29");
  await expect(page.locator(".mobileJournalMonth")).toContainText("2024年2月");
  await page.locator(".mobileJournalHome").click();
  await expect(date).toHaveValue(current);
});
