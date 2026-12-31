import { test, expect } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: "block",
});

test("the device keeps an automatic backup that can be downloaded", async ({
  page,
}) => {
  await page.goto("/#/today?day=2026-12-21");
  const input = page.getByLabel("日记原文");
  await input.fill("自动备份测试");
  // 数据变化后延迟打一份本机备份。
  await expect
    .poll(
      async () => {
        await page.waitForTimeout(2000);
        return page.evaluate(async () => {
          const dbs = await indexedDB.databases();
          return dbs.some((one) => one.name === "lifelog-snapshots");
        });
      },
      { timeout: 30000 },
    )
    .toBe(true);

  await page.getByRole("link", { name: "我" }).click();
  await page.getByText("数据与备份", { exact: true }).click();
  await expect(page.getByText("本机自动备份", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /下载最近一次自动备份/ }),
  ).toBeVisible();
});
