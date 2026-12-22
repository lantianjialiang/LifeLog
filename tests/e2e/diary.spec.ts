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
  await page.locator("summary").click();
  page.on("dialog", (d) => void d.accept());
  await page.getByText("恢复此版本").click();
  await expect(page.locator("article").first()).toContainText("合成记录");
  await page.getByText("日历", { exact: true }).last().click();
  await page.getByRole("searchbox").fill("🌱");
  await expect(page.locator(".row")).toHaveCount(1);
});
