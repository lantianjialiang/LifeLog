import { test, expect } from "@playwright/test";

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
  await page.route("**/assets/index-*.js", (route) => route.abort());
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
