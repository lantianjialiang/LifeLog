import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 320, height: 780 },
  timezoneId: "UTC",
});

const day = "/#/today?day=2026-12-22";
const known = "lifelog-medal-notices";

test("saving an entry announces a medal once and links to its detail", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("lifelog-style", "plain"),
  );
  await page.clock.setFixedTime(new Date("2026-12-22T12:00:00Z"));
  await page.goto(day);
  const notice = page.locator(".medalUnlockNotice");
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), known))
    .toBe("[]");

  await page.getByLabel("日记原文").fill("下午和朋友在公园散步。".repeat(4));
  await expect(notice).toContainText("获得新勋章");
  await expect(notice).toContainText("初见");
  await expect(
    notice.getByRole("button", { name: "关闭勋章提醒" }),
  ).toBeVisible();
  await notice.getByRole("link", { name: "查看勋章" }).click();
  await expect(page).toHaveURL(/panel=medals&id=first$/);
  await expect(page.getByRole("heading", { name: "初见" })).toBeVisible();
  await expect(page.getByRole("button", { name: "分享勋章" })).toBeVisible();
  await expect(notice).toHaveCount(0);

  // Upgrading with a pre-existing diary quietly initializes the baseline.
  await page.evaluate((key) => localStorage.removeItem(key), known);
  await page.reload();
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), known))
    .toBe('["first"]');
  await expect(notice).toHaveCount(0);
});

test("a save that unlocks several medals groups the notice and can be dismissed", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-22T12:00:00Z"));
  await page.goto(day);
  const notice = page.locator(".medalUnlockNotice");
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), known))
    .toBe("[]");
  await page.getByLabel("日记原文").fill("晚饭后散步");
  await expect(notice).toContainText("获得 2 枚新勋章");
  await expect(notice.getByRole("link", { name: "查看勋章" })).toHaveAttribute(
    "href",
    "#/settings?panel=medals",
  );
  await notice.getByRole("button", { name: "关闭勋章提醒" }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("日记原文")).toHaveValue("晚饭后散步");
  await expect(notice).toHaveCount(0);

  await page.goto("/#/review?tab=week&week=2026-12-21&mode=write");
  await page.getByLabel("周记正文").fill("写下了第一篇周记。");
  await expect(notice).toContainText("周更作者");
  await expect(notice.getByRole("link", { name: "查看勋章" })).toHaveAttribute(
    "href",
    "#/settings?panel=medals&id=weekly",
  );
});
