import { test, expect } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

test("the backup panel puts local backups first and aligns both forms", async ({
  page,
}) => {
  await page.goto("/#/settings?panel=backup");
  await expect(page.locator(".settingsDetail h2")).toHaveText([
    "数据与备份",
    "本地备份",
    "GitHub 同步",
  ]);
  // 本地备份的输入框和按钮要和 GitHub 那边的输入框和按钮对齐。
  const local = await page
    .getByLabel("压缩密码", { exact: true })
    .boundingBox();
  const remote = await page.locator(".syncFields input").first().boundingBox();
  const localButton = await page
    .locator(".backupActions button")
    .first()
    .boundingBox();
  const remoteButton = await page
    .locator(".syncActions button")
    .first()
    .boundingBox();
  expect(Math.round(local!.x)).toBe(Math.round(remote!.x));
  expect(Math.round(localButton!.x)).toBe(Math.round(remoteButton!.x));
  // 手机宽度下导出和导入并排，各占一半，不分成两行。
  const exportButton = await page
    .getByRole("button", { name: "导出备份" })
    .boundingBox();
  const importButton = await page.locator(".backupActions .file").boundingBox();
  expect(Math.round(exportButton!.y)).toBe(Math.round(importButton!.y));
  expect(
    Math.abs(exportButton!.width - importButton!.width),
  ).toBeLessThanOrEqual(1);
});

test("the update notice clears itself instead of sticking to the top", async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("lifelog-just-updated", "1");
    sessionStorage.setItem(
      "lifelog-auto-backup",
      JSON.stringify({
        at: Date.now(),
        days: 3,
        local: true,
        remote: false,
      }),
    );
  });
  await page.goto("/#/settings");
  await expect(page.getByText("已更新到最新版本")).toBeVisible();
  await expect(page.getByText("升级前已自动备份")).toBeVisible();
  await expect(page.getByText("已更新到最新版本")).toBeHidden({
    timeout: 20000,
  });
  await expect(page.getByText("升级前已自动备份")).toBeHidden({
    timeout: 20000,
  });
});
