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
  await page.getByText("导出 ZIP").click();
  const download = await file;
  const path = test.info().outputPath("synthetic.zip");
  await download.saveAs(path);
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
  } finally {
    await other.close();
  }
});
