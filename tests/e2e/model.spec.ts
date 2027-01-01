import { test, expect } from "@playwright/test";
import { generateDailySummary } from "./mock-daily-summary";

test.use({ serviceWorkers: "block" });

test.describe("alternate model", () => {
  test("keeps two profiles and sends a refused draft to the alternate only with consent", async ({
    page,
  }) => {
    const domestic = "https://domestic.example.com/v1";
    const overseas = "https://overseas.example.com/v1";
    const calls: { url: string; auth: string; data: string }[] = [];
    for (const url of [domestic, overseas]) {
      await page.route(`${url}/chat/completions`, async (route) => {
        const request = route.request();
        calls.push({
          url,
          auth: request.headers().authorization ?? "",
          data: request.postData() ?? "",
        });
        await route.fulfill({
          headers: { "access-control-allow-origin": "*" },
          json: {
            choices:
              url === domestic
                ? [
                    {
                      finish_reason: "content_filter",
                      message: { content: null, refusal: "Synthetic refusal" },
                    },
                  ]
                : [{ message: { content: "备用模型生成的总结" } }],
          },
        });
      });
    }
    await page.addInitScript((base) => {
      if (!localStorage.getItem("lifelog-ai-settings")) {
        localStorage.setItem(
          "lifelog-ai-settings",
          JSON.stringify({ base, model: "legacy", remote: true }),
        );
      }
    }, domestic);
    await page.goto("/#/settings?panel=model");
    const base = page.getByLabel("API Base URL");
    const key = page.getByLabel("API Key");
    const model = page.getByLabel("模型名称");
    const save = page.getByRole("button", { name: "保存配置", exact: true });

    await expect(model).toHaveValue("legacy");
    await expect(base).toHaveValue(domestic);
    await key.fill("domestic-key");
    await save.click();
    await expect(
      page.getByRole("status").filter({ hasText: "已保存" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "海外模型" }).click();
    await expect(key).toHaveValue("");
    await base.fill(overseas);
    await model.fill("overseas");
    await key.fill("overseas-key");
    await page.getByRole("button", { name: "保存并设为默认" }).click();
    await expect(page.getByText("已设为默认模型")).toBeVisible();

    await page.reload();
    await expect(base).toHaveValue(overseas);
    await expect(key).toHaveValue("overseas-key");
    await page.getByRole("button", { name: "国内模型" }).click();
    await expect(base).toHaveValue(domestic);
    await expect(key).toHaveValue("domestic-key");
    const saved = await page.evaluate(() =>
      localStorage.getItem("lifelog-ai-settings"),
    );
    expect(saved).not.toContain("domestic-key");
    expect(saved).not.toContain("overseas-key");
    await page.getByRole("button", { name: "保存并设为默认" }).click();
    await expect(page.getByText("已设为默认模型")).toBeVisible();

    await page.getByRole("link", { name: "今日" }).click();
    await page.getByLabel("日记原文").fill("用于测试备用模型的日记原文");
    await page.getByText("保存日记", { exact: true }).click();
    const generate = page.getByRole("button", {
      name: "生成总结",
      exact: true,
    });
    async function respondToRetry(accept: boolean) {
      const response = page.waitForEvent("dialog").then(async (dialog) => {
        const message = dialog.message();
        if (accept) await dialog.accept();
        else await dialog.dismiss();
        return message;
      });
      const [message] = await Promise.all([response, generate.click()]);
      expect(message).toContain("模型拒绝处理本次内容");
      expect(message).toContain(`overseas (${overseas}/chat/completions)`);
    }

    await respondToRetry(false);
    await expect(
      page.getByText("模型拒绝处理本次内容。", { exact: true }),
    ).toBeVisible();
    expect(calls.map(({ url }) => url)).toEqual([domestic]);
    await respondToRetry(true);
    await expect(page.locator(".summaryCard .reading")).toHaveText(
      "备用模型生成的总结",
    );
    expect(calls.map(({ url, auth }) => [url, auth])).toEqual([
      [domestic, "Bearer domestic-key"],
      [domestic, "Bearer domestic-key"],
      [overseas, "Bearer overseas-key"],
    ]);
    expect(calls[2]?.data).toContain("用于测试备用模型的日记原文");
  });
});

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
  await expect(prompt).toHaveValue(/## 今日纪事/);
  await expect(prompt).toHaveValue(/每件事单独成段/);
  await expect(prompt).toHaveValue(/## 今日感受/);
  await expect(prompt).toHaveValue(/## 今日思考/);
  await expect(prompt).toHaveValue(/## 值得记住的瞬间/);
  await expect(prompt).toHaveValue(/最多 650 字/);
  await expect(prompt).toHaveValue(/## 标签/);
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
test.describe("mobile cloud configuration", () => {
  test.use({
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
