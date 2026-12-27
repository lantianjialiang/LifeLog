import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

test("review keeps entry text private and shares one model connection action", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("窗外的雨停了。");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review?tab=month&month=2024-02");
  for (const name of ["月", "年", "全部"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("link", { name: "连接 AI 模型", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("窗外的雨停了。")).toHaveCount(0);
    await expect(page.getByText("读全文")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "月", exact: true }).click();
  await page.getByRole("button", { name: "写月记", exact: true }).click();
  const connect = page.getByRole("link", {
    name: "连接 AI 模型",
    exact: true,
  });
  await expect(connect).toHaveAttribute("href", "#/settings?panel=model");
  await expect(connect).toHaveClass(/summaryOption/);
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  await page.getByRole("button", { name: "月", exact: true }).click();
  await page.getByLabel("回顾月份").fill("2024-03");
  await page.getByRole("link", { name: "2024-03-19" }).click();
  await expect(page).toHaveURL(/today\?day=2024-03-19$/);
  await expect(page.getByLabel("日记原文")).toHaveValue("");
});
