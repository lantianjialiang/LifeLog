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
  await expect(page.getByText(/历史版本/)).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.getByRole("link", { name: "设置" }).click();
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
    await other.goto("/#/settings");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText(/可新增 1 天/)).toBeVisible();
    await other.getByText("确认导入").click();
    await expect(other.getByText(/已导入 1 天/)).toBeVisible();
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText(/重复 1 天/)).toBeVisible();
    await other.goto("/#/today?day=2024-02-29");
    await expect(other.locator(".prose")).toHaveText("测试原文 ☀\n第二行");
    await expect(other.getByLabel("AI 总结")).toHaveValue("合成总结");
    await other.getByLabel("日记原文").fill("新增");
    await other.getByText("保存修改").click();
    await expect(other.getByText("新增", { exact: true })).toBeVisible();
    await expect(other.locator(".entry")).toHaveCount(1);
    await other.goto("/#/settings");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText("确认导入")).toBeDisabled();
    await other.getByLabel("2024-02-29 冲突处理").selectOption("both");
    await other.getByText("确认导入").click();
    await expect(other.getByText(/已导入 1 天/)).toBeVisible();
    await other.goto("/#/today?day=2024-02-29");
    await expect(other.locator(".prose").first()).toContainText("新增");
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
