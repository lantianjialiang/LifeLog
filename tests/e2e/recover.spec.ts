import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.use({ serviceWorkers: "block" });

test("a failed cursor leaves saved diaries, review and calendar accessible", async ({
  page,
}) => {
  const day = "2024-02-29";
  await page.clock.setFixedTime(new Date(2028, 1, 29, 12));
  await page.goto("/#/today?day=" + day);
  const diary = page.getByLabel("日记原文");
  await diary.fill("已保存的日记");
  await page.getByRole("button", { name: "保存日记" }).click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  const photoDay = "2024-02-28";
  await page.getByRole("button", { name: photoDay }).click();
  await page
    .locator(".dayPhotos input[type=file]")
    .setInputFiles("public/icon-192.png");
  await expect(
    page.getByRole("heading", { name: "照片 · 1 张" }),
  ).toBeVisible();
  await page.getByRole("button", { name: day }).click();
  await page.addInitScript(() => {
    const original = IDBIndex.prototype.openKeyCursor;
    IDBIndex.prototype.openKeyCursor = function (...args) {
      if (this.objectStore.name === "photos" && this.name === "day")
        throw new DOMException("Unable to open cursor", "UnknownError");
      return original.apply(this, args);
    };
    const openCursor = IDBObjectStore.prototype.openCursor;
    IDBObjectStore.prototype.openCursor = function (...args) {
      if (this.name === "pages")
        throw new DOMException("Unable to open cursor", "UnknownError");
      return openCursor.apply(this, args);
    };
  });
  await page.reload();
  await expect(diary).toHaveValue("已保存的日记");
  await expect(page.getByRole("button", { name: photoDay })).toHaveClass(
    /\bhas\b/,
  );
  await page.getByRole("button", { name: photoDay }).click();
  await expect(
    page.getByRole("heading", { name: "照片 · 1 张" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "回顾", exact: true }).click();
  await expect(page.getByRole("button", { name: "写周记" })).toBeVisible();
  await expect(page.getByText(/暂时无法读取照片回忆/)).toBeVisible();
  await page.getByRole("button", { name: /那年今日/ }).click();
  await expect(page.getByRole("link", { name: /已保存的日记/ })).toBeVisible();
  for (const period of ["月", "年", "全部"]) {
    const tab = page.getByRole("button", { name: period, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "记忆发现" })).toBeVisible();
  }
  await page.goto("/#/calendar?day=" + photoDay);
  await expect(page.getByRole("button", { name: photoDay })).toHaveClass(
    /\bhas\b/,
  );
  await expect(page.getByRole("link", { name: "查看照片" })).toBeVisible();
});

test("a failed bundle shows recovery actions instead of a blank page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem("lifelog-theme", "dark"));
  await page.route("**/assets/*", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "应用加载失败" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "重新加载" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "清除缓存并重载" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "测试网络连接" }),
  ).toBeVisible();
  const exportAction = page.getByRole("link", { name: "紧急导出日记" });
  await expect(exportAction).toBeInViewport();
  await expect(page.locator(".recover")).toHaveCSS(
    "background-color",
    "rgb(27, 32, 42)",
  );
  const exportBox = (await exportAction.boundingBox())!;
  const reload = (await page
    .getByRole("button", { name: "重新加载" })
    .boundingBox())!;
  expect(exportBox.height).toBeGreaterThanOrEqual(48);
  expect(exportBox.width).toBe(reload.width);
  expect(exportBox.y).toBeLessThan(reload.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("emergency export restores a diary and its photo when the whole app bundle fails", async ({
  page,
  browser,
  baseURL,
}) => {
  const day = "2024-02-29";
  const diaryUrl = "/#/today?day=" + day + "&memory=1";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(diaryUrl);
  await page.getByLabel("日记原文").fill("这篇日记和照片需要从白屏中找回。");
  await expect(page.getByText("日记已保存", { exact: true })).toBeVisible();
  await page
    .locator(".dayPhotos input[type=file]")
    .setInputFiles("public/icon-192.png");
  await page.getByRole("button", { name: "icon-192" }).click();
  await page.getByLabel("照片标题").fill("白屏前的照片");
  await page.getByLabel("照片说明").fill("与这一天绑定的说明");
  await page.getByRole("button", { name: "保存照片信息" }).click();
  await expect(
    page.getByRole("button", { name: /白屏前的照片/ }),
  ).toHaveAttribute("aria-expanded", "false");

  await page.route("**/assets/*", (route) => route.abort());
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "应用加载失败" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "紧急导出日记" }).click();
  await expect(page).toHaveURL(/\/recovery\.html$/);
  await page.getByLabel(/导出月份/).fill("2024-02");
  await page.getByRole("button", { name: "准备紧急备份" }).click();
  const downloaded = page.waitForEvent("download");
  await page
    .getByRole("link", { name: /下载 LifeLog-recovery-2024-02\.zip/ })
    .click();
  const saved = await downloaded;
  const buffer = await readFile(await saved.path());

  const restored = await browser.newPage({ baseURL });
  try {
    await restored.goto("/#/settings?panel=backup");
    await restored.getByLabel("选择 ZIP").setInputFiles({
      name: saved.suggestedFilename(),
      mimeType: "application/zip",
      buffer,
    });
    await restored.getByRole("button", { name: "确认导入" }).click();
    await expect(
      restored.getByRole("status").filter({ hasText: "已导入" }),
    ).toContainText("1 张照片");
    await restored.goto(diaryUrl);
    await expect(restored.getByLabel("日记原文")).toHaveValue(
      "这篇日记和照片需要从白屏中找回。",
    );
    const photo = restored.getByRole("button", { name: /白屏前的照片/ });
    await expect(photo).toContainText("与这一天绑定的说明");
    await photo.click();
    await expect
      .poll(() =>
        restored
          .getByRole("img", { name: "白屏前的照片" })
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
  } finally {
    await restored.close();
  }
});

test("the recovery page can copy diagnostics for the user", async ({
  page,
  context,
  browserName,
}) => {
  // 只有 Chromium 支持授权剪贴板权限，其它浏览器靠长按复制。
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/assets/index-*.js", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "应用加载失败" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "复制诊断信息" }).click();
  // 诊断信息要显示出来，手机上长按就能复制。
  await expect(page.locator("textarea")).toHaveValue(/LifeLog 诊断/);
  await expect(page.getByText(/诊断信息已复制|长按/)).toBeVisible();
  // 剪贴板 API 只有部分浏览器可用，其它浏览器至少能长按复制。
  if (browserName === "chromium") {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("LifeLog 诊断");
  }
});

test("the diary opens even when the saved API key cannot be read", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto.subtle, "decrypt", {
      value: () => new Promise(() => {}),
      configurable: true,
    });
  });
  await page.goto("/");
  await expect(page.getByLabel("日记原文")).toBeVisible();
});
