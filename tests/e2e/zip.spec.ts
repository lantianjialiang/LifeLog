import { test, expect } from "@playwright/test";
test("download offline, restore in clean browser and reject duplicate", async ({
  page,
  browser,
  context,
  baseURL,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("测试原文 ☀\n第二行");
  await page.getByText("保存日记").click();
  await page.getByLabel("AI 总结").fill("合成总结");
  await page.getByText("保存总结").click();
  await expect(page.getByText(/AI 总结已保存/)).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.getByRole("link", { name: "我" }).click();
  await page.getByText("数据与备份", { exact: true }).click();
  page.on("dialog", (d) => void d.accept());
  const file = page.waitForEvent("download", { timeout: 10000 });
  await page.getByText("导出备份").click();
  const download = await file;
  const path = test.info().outputPath("synthetic.zip");
  await download.saveAs(path);
  await page.getByText("已保存备份").click();
  await expect(page.getByText(/最近确认备份/)).toBeVisible();
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto("/#/settings?panel=backup");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText(/可新增 1 天/)).toBeVisible();
    await other.getByText("确认导入").click();
    await expect(other.getByText(/已导入 1 天/)).toBeVisible();
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText(/重复 1 天/)).toBeVisible();
    await other.goto("/#/today?day=2024-02-29");
    await expect(other.getByLabel("日记原文")).toHaveValue(
      "测试原文 ☀\n第二行",
    );
    await expect(other.getByLabel("AI 总结")).toHaveValue("合成总结");
    await other.getByLabel("日记原文").fill("新增");
    await other.getByText("保存修改").click();
    await expect(other.getByText("本地已保存")).toBeVisible();
    await expect(other.getByLabel("日记原文")).toHaveValue("新增");
    await expect(other.locator(".entry")).toHaveCount(0);
    await other.goto("/#/settings?panel=backup");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText("确认导入")).toBeDisabled();
    await other.getByLabel("2024-02-29 冲突处理").selectOption("both");
    await other.getByText("确认导入").click();
    await expect(other.getByText(/已导入 1 天/)).toBeVisible();
    await other.goto("/#/today?day=2024-02-29");
    await expect(other.getByLabel("日记原文")).toHaveValue(/新增/);
  } finally {
    await other.close();
  }
});
test("reminds after seven days with changes and snoozes", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("日记原文").fill("测试");
  await page.getByText("保存日记").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem("backup-confirmed", String(Date.now() - 8 * 86400000)),
  );
  await page.reload();
  await page.getByText("明天提醒").click();
  await page.reload();
  await expect(page.getByLabel("日记原文")).toBeVisible();
  await expect(page.getByText("明天提醒")).toHaveCount(0);
});
test("cloud settings restore requires opt-in and never transfers a key to another endpoint", async ({
  page,
}) => {
  await page.goto("/#/settings?panel=model");
  await page.getByText(/高级设置/).click();
  const base = page.getByLabel("API Base URL");
  const key = page.getByLabel("API Key");
  const model = page.getByLabel("模型名称");
  const prompt = page.getByLabel("系统提示词");
  await model.fill("synthetic");
  await base.fill("https://example.org/v1");
  await key.fill("synthetic-only");
  await prompt.fill("自定义摘要");
  await page.getByText("保存配置", { exact: true }).click();
  await expect(page.locator(".connection")).toContainText("已保存");
  page.on("dialog", (d) => void d.accept());
  await page.goto("/#/settings?panel=backup");
  const file = page.waitForEvent("download");
  await page.getByText("导出备份").click();
  const path = test.info().outputPath("settings.zip");
  await (await file).saveAs(path);
  await page.getByText("已保存备份").click();
  for (const address of [
    "https://example.org/v1",
    "https://another.example.org/v1",
  ]) {
    await page.goto("/#/settings?panel=model");
    await page.getByText(/高级设置/).click();
    if ((await base.inputValue()) !== address) await base.fill(address);
    await model.fill("changed");
    await key.fill("existing-only");
    await prompt.fill("不同的提示");
    await page.getByText("保存配置", { exact: true }).click();
    await expect(page.locator(".connection")).toContainText("已保存");
    await expect(model).toHaveValue("changed");
    await page.goto("/#/settings?panel=backup");
    await page.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(page.getByText("确认导入")).toBeDisabled();
    await page.getByLabel("恢复云端模型配置").check();
    await page.getByText("确认导入").click();
    await expect(page.getByText(/已恢复云端模型配置/)).toBeVisible();
    await page.goto("/#/settings?panel=model");
    await expect(page.locator(".connection")).toHaveText("尚未测试连接");
    await expect(model).toHaveValue("synthetic");
    await expect(prompt).toHaveValue("自定义摘要");
    await expect(base).toHaveValue("https://example.org/v1");
    await expect(key).toHaveValue(
      address === "https://example.org/v1" ? "existing-only" : "",
    );
  }
  await page.reload();
  await expect(model).toHaveValue("synthetic");
  await expect(key).toHaveValue("");
});
