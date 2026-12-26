import { test, expect } from "@playwright/test";
import { generateDailySummary } from "./mock-daily-summary";
test("connection, consent, prompt and key lifetime", async ({ page }) => {
  const calls: string[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    if (route.request().url().endsWith("/models")) {
      await route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: { data: [{ id: "synthetic" }] },
      });
      return;
    }
    calls.push(route.request().postData() ?? "");
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { choices: [{ message: { content: "合成结果" } }] },
    });
  });
  await page.goto("/#/settings?panel=model");
  await page.getByLabel("模型名称").fill("synthetic");
  await page.getByLabel("API Base URL").fill("https://api.example.com/v1");
  await page.getByLabel("API Key").fill("synthetic-only");
  await page.getByRole("button", { name: "获取模型列表" }).click();
  await expect(page.locator("#models option")).toHaveAttribute(
    "value",
    "synthetic",
  );

  await page.getByText("提示词", { exact: true }).click();
  const prompt = page.getByLabel("系统提示词");
  await expect(prompt).toHaveValue(/## \{日期8\}/);
  await expect(prompt).toHaveValue(/连贯的自然段/);
  await expect(prompt).not.toHaveValue(/不压缩、不概括/);
  await prompt.fill("测试提示");
  await page.getByText("测试连接并保存").click();
  await expect(page.getByText(/连接成功/)).toBeVisible();
  await expect(page.locator(".connection")).toContainText("连接成功");
  expect(calls[0]).not.toContain("测试提示");
  await page.getByRole("link", { name: "今日" }).click();
  await page.getByLabel("日记原文").fill("合成原文");
  await page.getByText("保存日记").click();
  await generateDailySummary(page);
  await expect(page.locator(".summaryCard .reading")).toHaveText("合成结果");
  expect(calls).toHaveLength(2);
  expect(calls[1]).toContain("测试提示");
  expect(calls[1]).toContain("合成原文");
  await page.goto("/#/settings?panel=model");
  await page.reload();
  await expect(page.getByLabel("API Key")).toHaveValue("synthetic-only");
  await expect(page.getByLabel("模型名称")).toHaveValue("synthetic");
});
test("monthly review allows sparse days with approval, excludes adjacent months", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    const payload = route.request().postDataJSON();
    const input = JSON.parse(payload.messages[1].content);
    const daily = "日记原文" in input;
    if (!daily) calls.push(route.request().postData() ?? "");
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        choices: [
          {
            message: {
              content: daily ? "整理稿" + input.日期 : "测试月度回顾",
            },
          },
        ],
      },
    });
  });
  await page.goto("/#/settings?panel=model");
  await page.getByLabel("模型名称").fill("synthetic");
  await page.getByLabel("API Base URL").fill("https://api.example.com/v1");
  await page.getByText("保存配置", { exact: true }).click();
  for (const day of ["2025-02-28", "2025-03-01", "2025-03-02", "2025-03-03"]) {
    await page.goto("/#/today?day=" + day);
    await expect(page.getByLabel("日记日期")).toHaveValue(day);
    await page.getByLabel("日记原文").fill("合成" + day);
    await page.getByText("保存日记").click();
    await expect(page.getByText("日记已保存")).toBeVisible();
    await generateDailySummary(page);
    if (day.startsWith("2025-03")) {
      await page.getByRole("link", { name: "回顾" }).click();
      await page.getByText("月", { exact: true }).click();
      await page.getByLabel("回顾月份").fill("2025-03");
      if (day !== "2025-03-03")
        await expect(page.getByText("生成本月总结")).toBeEnabled();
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
  expect(calls[0]).not.toContain("合成2025");
  for (const d of ["01", "02", "03"])
    expect(calls[0]).toContain("整理稿2025-03-" + d);
});

test.describe("mobile cloud configuration", () => {
  test.use({
    serviceWorkers: "block", // Keep requests visible to the mocked API after reopening.
    hasTouch: true,
    isMobile: true,
    viewport: { width: 402, height: 874 },
    colorScheme: "dark",
  });
  test("touch navigation, reopen, authenticated summary and clear", async ({
    page,
    context,
  }) => {
    const auth: string[] = [];
    await context.route("https://api.example.com/**", async (route) => {
      auth.push(route.request().headers().authorization ?? "");
      await route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: { choices: [{ message: { content: "测试成功" } }] },
      });
    });
    await page.goto("/");
    await page.getByLabel("日记原文").fill("用来测试的日记");
    await expect(page.getByText("日记已保存")).toBeVisible();
    await page.getByLabel("日记原文").blur();
    for (const name of ["日历", "回顾", "今日", "我"]) {
      const link = page.getByRole("link", { name, exact: true });
      await link.tap({ position: { x: 6, y: 20 } });
      await expect(link).toHaveAttribute("aria-current", "page");
    }
    await page.getByText("AI 模型", { exact: true }).tap();
    await expect(page.getByText("本机模型")).toHaveCount(0);
    await page.getByLabel("模型名称").fill("synthetic");
    await page.getByLabel("API Base URL").fill("https://api.example.com/v1");
    await page.getByLabel("API Key").fill("synthetic-only");
    await page.getByText("测试连接并保存").tap();
    await expect(page.locator(".connection")).toContainText("连接成功");
    expect(
      await page.evaluate(() => localStorage.getItem("lifelog-ai-settings")),
    ).not.toContain("synthetic-only");
    await page.getByRole("link", { name: "今日" }).tap();
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto("/");
    await reopened.getByRole("button", { name: /AI 总结/ }).tap();
    expect(auth).toEqual(["Bearer synthetic-only"]);
    await generateDailySummary(reopened);
    await expect(reopened.locator(".reading")).toHaveText("测试成功");
    await reopened.getByText("‹ 返回").tap();
    expect(auth).toEqual(["Bearer synthetic-only", "Bearer synthetic-only"]);
    await reopened.getByRole("link", { name: "我" }).tap();
    await reopened.getByText("AI 模型", { exact: true }).tap();
    await reopened
      .getByLabel("API Base URL")
      .fill("https://different.example.com/v1");
    await expect(reopened.getByLabel("API Key")).toHaveValue("");
    await reopened.getByText("保存配置", { exact: true }).tap();
    await expect(reopened.locator(".connection")).toContainText("已保存");
    await reopened.reload();
    await expect(reopened.getByLabel("API Key")).toHaveValue("");
  });
});
