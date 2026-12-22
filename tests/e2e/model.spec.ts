import { test, expect } from "@playwright/test";
test("connection, consent, prompt and key lifetime", async ({ page }) => {
  const calls: string[] = [];
  await page.route("http://127.0.0.1:11434/**", async (route) => {
    calls.push(route.request().postData() ?? "");
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { choices: [{ message: { content: "合成结果" } }] },
    });
  });
  await page.goto("/#/settings");
  await page.getByLabel("模型名称").fill("synthetic");
  await page.getByLabel("API Key").fill("synthetic-only");
  await page.getByText(/每日摘要 ·/).click();
  const prompt = page.getByLabel("系统提示词");
  await expect(prompt).toHaveValue(/值得记住的瞬间/);
  await prompt.fill("测试提示");
  await page.getByText("保存并测试连接").click();
  await expect(page.getByText(/连接成功/)).toBeVisible();
  await expect(page.locator(".connection")).toContainText("已连接");
  expect(calls[0]).not.toContain("测试提示");
  await page.getByRole("link", { name: "今日" }).click();
  await page.getByLabel("日记原文").fill("合成原文");
  await page.getByText("保存日记").click();
  page.once("dialog", (d) => void d.dismiss());
  await page.getByText("生成每日摘要").click();
  expect(calls).toHaveLength(1);
  page.once("dialog", (d) => void d.accept());
  await page.getByText("生成每日摘要").click();
  await expect(page.getByLabel("AI 总结")).toHaveValue("合成结果");
  expect(calls[1]).toContain("测试提示");
  expect(calls[1]).toContain("合成原文");
  await page.goto("/#/settings");
  await page.reload();
  await expect(page.getByLabel("API Key")).toHaveValue("");
  await expect(page.getByLabel("模型名称")).toHaveValue("synthetic");
});
