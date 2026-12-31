import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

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
