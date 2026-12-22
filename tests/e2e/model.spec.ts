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
  await page.getByText(/高级设置/).click();
  await page.getByLabel("API Key").fill("synthetic-only");

  const prompt = page.getByLabel("系统提示词");
  await expect(prompt).toHaveValue(/值得记住的瞬间/);
  await prompt.fill("测试提示");
  await page.getByText("测试连接并保存").click();
  await expect(page.getByText(/连接成功/)).toBeVisible();
  await expect(page.locator(".connection")).toContainText("连接成功");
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
test("monthly review requires three days and approval, excludes adjacent months", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("http://127.0.0.1:11434/**", async (route) => {
    calls.push(route.request().postData() ?? "");
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { choices: [{ message: { content: "测试月度回顾" } }] },
    });
  });
  await page.goto("/#/settings");
  await page.getByLabel("模型名称").fill("synthetic");
  await page.getByText(/高级设置/).click();
  await page.getByText("保存配置", { exact: true }).click();
  for (const day of ["2025-02-28", "2025-03-01", "2025-03-02", "2025-03-03"]) {
    await page.goto("/#/today?day=" + day);
    await expect(page.getByLabel("日记日期")).toHaveValue(day);
    await page.getByLabel("日记原文").fill("合成" + day);
    await page.getByText("保存日记").click();
    await expect(page.getByText("本地已保存")).toBeVisible();
    if (day.startsWith("2025-03")) {
      await page.getByRole("link", { name: "回顾" }).click();
      await page.getByLabel("回顾月份").fill("2025-03");
      if (day !== "2025-03-03")
        await expect(page.getByText("生成本月总结")).toBeDisabled();
    }
  }
  page.once("dialog", (d) => void d.dismiss());
  await page.getByText("生成本月总结").click();
  expect(calls).toHaveLength(0);
  page.once("dialog", (d) => void d.accept());
  await page.getByText("生成本月总结").click();
  await expect(page.getByText("测试月度回顾")).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).not.toContain("2025-02-28");
  for (const d of ["01", "02", "03"])
    expect(calls[0]).toContain("合成2025-03-" + d);
});
