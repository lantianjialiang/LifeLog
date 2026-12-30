import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("photos stay with their day and appear in calendar and memories", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 26, 12));
  await page.goto("/#/today?day=2025-12-26&memory=1");
  await page
    .locator(".dayPhotos input[type=file]")
    .setInputFiles("public/icon-192.png");
  await expect(
    page.getByRole("heading", { name: "照片 · 1 张" }),
  ).toBeVisible();
  await expect(page.locator(".photoThumb")).toHaveCSS("object-fit", "contain");
  await page.getByRole("button", { name: "icon-192" }).click();
  const preview = page.getByRole("img", { name: "icon-192" });
  await expect(preview).toHaveCSS("object-fit", "contain");
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByLabel("照片标题").fill("冬日散步");
  await page.getByLabel("照片说明").fill("河边拍了一张。");
  await page.getByRole("button", { name: "保存照片信息" }).click();
  await expect(page.getByRole("button", { name: /冬日散步/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.reload();
  await expect(page.getByRole("button", { name: /冬日散步/ })).toContainText(
    "河边拍了一张。",
  );

  await page.goto("/#/calendar?day=2025-12-26");
  await expect(page.getByRole("button", { name: "2025-12-26" })).toHaveClass(
    /has/,
  );
  await expect(page.getByRole("link", { name: "查看照片" })).toBeVisible();
  await page.getByRole("link", { name: "回顾", exact: true }).click();
  await page.getByRole("button", { name: /那年今日/ }).click();
  await expect(page.getByRole("link", { name: /2025-12-26/ })).toContainText(
    "有照片",
  );
  await page.getByRole("button", { name: /随机回忆/ }).click();
  await page.getByRole("link", { name: /2025-12-26/ }).click();
  await page.getByRole("button", { name: /冬日散步/ }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "删除照片" }).click();
  await expect(
    page.getByRole("heading", { name: "照片 · 0 张" }),
  ).toBeVisible();
});

test("memory discovery offers anniversary and random memories", async ({
  page,
}) => {
  await page.goto("/#/review");
  const discovery = page.locator(".memoryDiscovery");
  await expect(discovery.getByRole("button")).toHaveCount(2);
  await expect(
    discovery.getByRole("button", { name: /那年今日/ }),
  ).toBeVisible();
  await expect(
    discovery.getByRole("button", { name: /随机回忆/ }),
  ).toBeVisible();
});
