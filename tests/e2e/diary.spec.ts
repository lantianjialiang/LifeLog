import { test, expect } from "@playwright/test";
test("draft, edit, history, offline and search", async ({ page, context }) => {
  await page.goto("/");
  const input = page.getByLabel("日记原文");
  await input.fill("合成记录🌱");
  await expect(page.getByText("草稿已保存")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(input).toHaveValue("合成记录🌱");
  await page.getByText("保存日记").click();
  await page.getByText("编辑").click();
  await input.fill("第二版");
  await page.getByText("保存修改").click();
  await page.getByText(/历史版本/).click();
  page.on("dialog", (d) => void d.accept());
  await page.getByText("恢复此版本").click();
  await expect(page.locator("article").first()).toContainText("合成记录");
  await page.getByText("日历", { exact: true }).last().click();
  await page.getByRole("searchbox").fill("🌱");
  await expect(page.locator(".row")).toHaveCount(1);
});
test("switch weeks and show tags from real saved summaries", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("下一周").click();
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-03-07");
  await page.getByLabel("上一周").click();
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-02-29");
  await page.getByLabel("日记原文").fill("测试文字");
  await page.getByText("保存日记").click();
  await page.getByLabel("AI 总结").fill("## 标签\n阅读、散步");
  await page.getByText("保存总结").click();
  await expect(page.getByText(/历史版本/)).toBeVisible();
  await page.getByRole("link", { name: "回顾" }).click();
  await page.getByLabel("回顾月份").fill("2024-02");
  await expect(page.locator(".stats h2")).toContainText("1 天有记录");
  await expect(page.getByText("#阅读")).toBeVisible();
  await expect(page.locator(".stats small")).toHaveText("AI 总结 11 字");
  await expect(page.locator(".stats b").nth(1)).toHaveText("4");
  await page.getByLabel("回顾月份").fill("2024-03");
  await expect(page.locator(".stats small")).toHaveText("AI 总结 0 字");
});
test("calendar continue editing loads saved text", async ({ page }) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("日历回带内容");
  await page.getByText("保存日记").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await page.getByRole("link", { name: "日历", exact: true }).click();
  await page.getByLabel("月份").fill("2024-02");
  await page.getByRole("button", { name: "2024-02-29" }).click();
  await page.getByRole("link", { name: "继续编辑" }).click();
  await expect(page.getByLabel("日记原文")).toHaveValue("日历回带内容");
});
