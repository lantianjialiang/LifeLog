import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { generateDailySummary } from "./mock-daily-summary";

test("a photo-only ZIP restores the image and caption in a clean browser", async ({
  page,
  browser,
  baseURL,
}) => {
  const day = "2024-02-29";
  await page.goto("/#/today?day=" + day + "&memory=1");
  await page
    .locator(".dayPhotos input[type=file]")
    .setInputFiles("public/icon-192.png");
  await page.getByRole("button", { name: "icon-192" }).click();
  await page.getByLabel("照片标题").fill("散步");
  await page.getByLabel("照片说明").fill("二月的河边。");
  await page.getByRole("button", { name: "保存照片信息" }).click();
  await expect(page.getByRole("button", { name: /散步/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.goto("/#/settings?panel=backup");
  await page.getByLabel("导出月份").fill("2024-02");
  page.once("dialog", (dialog) => dialog.accept());
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出备份" }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("LifeLog-2024-02.zip");
  const buffer = await readFile(await download.path());
  await expect(page.getByText(/所选月份的全部 ZIP/)).toBeVisible();
  await expect(page.getByRole("button", { name: "已保存备份" })).toHaveCount(0);
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto("/#/settings?panel=backup");
    await other.getByLabel("选择 ZIP").setInputFiles({
      name: "photos.zip",
      mimeType: "application/zip",
      buffer,
    });
    await other.getByRole("button", { name: "确认导入" }).click();
    await expect(
      other.getByRole("status").filter({ hasText: /已导入/ }),
    ).toContainText("1 张照片");
    await other.goto("/#/today?day=" + day + "&memory=1");
    const photo = other.getByRole("button", { name: /散步/ });
    await expect(photo).toContainText("二月的河边。");
    await photo.click();
    const preview = other.getByRole("img", { name: "散步" });
    await expect
      .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  } finally {
    await other.close();
  }
});

test("a split backup waits for the final ZIP before asking for confirmation", async ({
  page,
}) => {
  await page.goto("/#/settings?panel=backup");
  const exportButton = page.getByRole("button", { name: "导出备份" });
  await expect(exportButton).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("LifeLogLocal");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("photos", "readwrite");
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const photos = tx.objectStore("photos");
        const image = new Uint8Array(7 * 1024 * 1024);
        image.set([0xff, 0xd8]);
        image.set([0xff, 0xd9], image.length - 2);
        for (let i = 0; i < 5; i++) {
          photos.put({
            id: crypto.randomUUID(),
            day: "2024-02-29",
            added: i,
            image: image.buffer,
            title: "照片 " + i,
            description: "",
          });
        }
      });
    } finally {
      db.close();
    }
  });
  page.once("dialog", (dialog) => dialog.accept());
  const first = page.waitForEvent("download");
  await exportButton.click();
  expect((await first).suggestedFilename()).toMatch(/-1-of-2\.zip$/);
  const saved = page.getByRole("button", { name: "已保存备份" });
  await expect(saved).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem("backup-confirmed")),
  ).toBeNull();
  const second = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载第 2 / 2 卷" }).click();
  expect((await second).suggestedFilename()).toMatch(/-2-of-2\.zip$/);
  await saved.click();
  expect(
    await page.evaluate(() => localStorage.getItem("backup-confirmed")),
  ).toMatch(/^\d+$/);
});

test("download offline, restore in clean browser and reject duplicate", async ({
  page,
  browser,
  context,
  baseURL,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("测试原文 ☀\n第二行");
  await page.getByText("保存日记").click();
  await page.goto("/#/today?day=2024-02-29&summary=1");
  await page.getByRole("button", { name: "编辑总结内容" }).click();
  const summary = page.getByRole("textbox", { name: "AI 总结" });
  await summary.fill("合成总结");
  await summary.blur();
  await expect(page.getByText("AI 总结已保存", { exact: true })).toBeVisible();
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
    await expect(other.locator(".summaryCard .reading")).toHaveText("合成总结");
    await other.getByLabel("日记原文").fill("新增");
    await other.getByText("保存修改").click();
    await expect(other.getByText("日记已保存")).toBeVisible();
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
test("encrypted backup needs the right password on import", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("加密的原文");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/settings?panel=backup");
  page.on("dialog", (d) => void d.accept());
  await page.getByLabel("压缩密码").fill("秘密");
  const file = page.waitForEvent("download");
  await page.getByText("导出备份").click();
  const path = test.info().outputPath("secret.zip");
  await (await file).saveAs(path);
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto("/#/settings?panel=backup");
    await other.getByLabel("压缩密码").fill("错误");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText(/无法读取完整的 LifeLog ZIP/)).toBeVisible();
    await other.getByLabel("压缩密码").fill("秘密");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText(/可新增 1 天/)).toBeVisible();
    await other.getByText("确认导入").click();
    await expect(other.getByText(/已导入 1 天/)).toBeVisible();
  } finally {
    await other.close();
  }
});

test("reminds after seven days with changes and snoozes", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("日记原文").fill("测试");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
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
  const base = page.getByLabel("API Base URL");
  const key = page.getByLabel("API Key");
  const model = page.getByLabel("模型名称");
  const prompt = page.getByLabel("系统提示词");
  await model.fill("synthetic");
  await base.fill("https://example.org/v1");
  await key.fill("synthetic-only");
  await page.getByText("提示词", { exact: true }).click();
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
    if ((await base.inputValue()) !== address) await base.fill(address);
    await model.fill("changed");
    await key.fill("existing-only");
    await page.getByText("提示词", { exact: true }).click();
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

test("settings-only ZIP restores preferences in a clean browser after opt-in", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/#/settings?panel=backup");
  const profile = {
    nickname: "冬日",
    avatar:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  };
  await page.evaluate((p) => {
    localStorage.setItem("lifelog-profile", JSON.stringify(p));
    localStorage.setItem("lifelog-style", "plain");
    localStorage.setItem("lifelog-theme", "dark");
    localStorage.setItem("lifelog-language", "en");
  }, profile);
  await page.reload();
  page.on("dialog", (d) => void d.accept());
  const download = page.waitForEvent("download");
  await page.getByText("Export backup", { exact: true }).click();
  const path = test.info().outputPath("settings.zip");
  await (await download).saveAs(path);
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto("/#/settings?panel=backup");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(other.getByText("确认导入")).toBeDisabled();
    await other.getByLabel("恢复个人资料和界面设置").check();
    await other.getByText("确认导入").click();
    await expect(other.getByText(/interface settings restored/)).toBeVisible();
    await other.reload();
    await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(other.locator("html")).toHaveAttribute("data-style", "plain");
    await expect(other.locator("html")).toHaveAttribute("lang", "en");
    expect(
      await other.evaluate(() => localStorage.getItem("lifelog-profile")),
    ).toEqual(JSON.stringify(profile));
  } finally {
    await other.close();
  }
});

test("immediate export includes pending desktop draft and recoverable trash", async ({
  page,
  browser,
  baseURL,
}) => {
  page.on("dialog", (d) => void d.accept());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/today?day=2024-03-03");
  await page.getByLabel("日记原文").fill("待恢复的记录");
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  await page.getByLabel("更多").click();
  await page.getByText("删除", { exact: true }).click();
  await expect(page.getByLabel("日记原文")).toHaveValue("");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/today?day=2024-03-04");
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-03-04");
  const download = page.waitForEvent("download");
  await page.getByLabel("日记原文").fill("马上导出的草稿");
  await page.getByText("导出备份", { exact: true }).click();
  const path = test.info().outputPath("draft.zip");
  await (await download).saveAs(path);
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto("/#/settings?panel=backup");
    await other.getByLabel("选择 ZIP").setInputFiles(path);
    await expect(
      other.getByText(/可恢复草稿 1 份，最近删除 1 条/),
    ).toBeVisible();
    await other.getByText("确认导入").click();
    await expect(other.getByText(/已导入 0 天/)).toBeVisible();
    await other.goto("/#/today?day=2024-03-04");
    await expect(other.getByLabel("日记原文")).toHaveValue("马上导出的草稿");
    await other.goto("/#/settings");
    await other.getByText("最近删除", { exact: true }).click();
    await other.getByText("恢复", { exact: true }).click();
    await expect(other.getByText("暂无已删除的日记")).toBeVisible();
    await other.goto("/#/today?day=2024-03-03");
    await expect(other.getByLabel("日记原文")).toHaveValue("待恢复的记录");
  } finally {
    await other.close();
  }
});

test.describe("ZIP with generated reviews", () => {
  test.use({ serviceWorkers: "block" });

  test("zip keeps weekly and monthly summaries fresh after import", async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.route("https://api.example.com/**", async (route) => {
      const input = JSON.parse(
        route.request().postDataJSON().messages[1].content,
      ) as Record<string, unknown>;
      const text =
        "每日 AI 整理稿" in input
          ? "周记起稿"
          : "周记" in input
            ? "月记起稿"
            : "每日整理 " + input.日期;
      await route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: { choices: [{ message: { content: text } }] },
      });
    });
    await page.addInitScript(() =>
      localStorage.setItem(
        "lifelog-ai-settings",
        JSON.stringify({
          base: "https://api.example.com/v1",
          remote: true,
          model: "test",
        }),
      ),
    );
    await page.goto("/#/today?day=2026-12-21");
    await page.getByLabel("日记原文").fill("原文 2026-12-21");
    await page.getByText("保存日记", { exact: true }).click();
    await expect(page.getByText("日记已保存")).toBeVisible();
    await generateDailySummary(page);
    await page.goto("/#/review?tab=week&week=2026-12-21");
    await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
    await page.getByRole("button", { name: "写周记", exact: true }).click();
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "用 AI 起稿", exact: true }).click();
    await page.getByRole("button", { name: "‹ 回顾" }).click();
    await expect(page.locator(".reviewExcerpt")).toHaveText("周记起稿");
    await page.goto("/#/review?tab=month&month=2026-12");
    await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
    await page.getByRole("button", { name: "写月记", exact: true }).click();
    page.once("dialog", (d) => void d.accept());
    await page
      .getByRole("button", { name: "生成本月总结", exact: true })
      .click();
    await page.getByRole("button", { name: "‹ 回顾" }).click();
    await expect(page.locator(".reviewExcerpt")).toHaveText("月记起稿");

    await page.goto("/#/settings?panel=backup");
    page.on("dialog", (d) => void d.accept());
    const file = page.waitForEvent("download", { timeout: 10000 });
    await page.getByText("导出备份", { exact: true }).click();
    const path = test.info().outputPath("chain.zip");
    await (await file).saveAs(path);
    await page.getByText("已保存备份").click();

    const other = await browser.newPage({ baseURL });
    try {
      await other.goto("/#/settings?panel=backup");
      await other.getByLabel("选择 ZIP").setInputFiles(path);
      await other.getByText("确认导入").click();
      await expect(other.getByText(/已导入 1 天/)).toBeVisible();
      await other.goto("/#/review?tab=month&month=2026-12");
      await expect(other.locator(".childSummaries")).toContainText("周记起稿");
      await expect(other.locator(".childSummaries")).not.toContainText(
        "周记可更新",
      );
      await expect(other.getByText(/可更新/)).toHaveCount(0);
    } finally {
      await other.close();
    }
  });
});
