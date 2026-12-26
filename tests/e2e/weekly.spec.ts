import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
test("weekly editor previews diary inline and returns without leaving", async ({
  page,
}) => {
  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("本周某天原文");
  await expect(page.getByText(/已自动保存/)).toBeVisible();
  await page.goto("/#/review?tab=week&week=2026-12-21&mode=write");
  await page.getByRole("button", { name: "本周日记" }).click();
  await page.getByRole("button", { name: /12月23日/ }).click();
  await expect(page.locator(".weekDayView")).toContainText("本周某天原文");
  await expect(page).toHaveURL(/mode=write/);
  await page.getByRole("button", { name: "返回周记" }).click();
  await expect(page.locator(".weekDayView")).toHaveCount(0);
  await expect(page.getByLabel("周记正文")).toBeVisible();
});
test("weekly journal previews AI, autosaves and changes UI language", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    const messages = route.request().postDataJSON().messages;
    requests.push(JSON.parse(messages[1].content));
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        choices: [
          {
            message: {
              content: requests.length === 1 ? "每日整理" : "周记起稿",
            },
          },
        ],
      },
    });
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "lifelog-ai-settings",
      JSON.stringify({
        remote: true,
        base: "https://api.example.com/v1",
        model: "test",
      }),
    ),
  );
  await page.goto("/#/today?day=2026-12-23");
  const diary = page.getByLabel("日记原文");
  await expect(diary).toBeFocused();
  await expect(page.locator(".mobileWeek .seven button")).toHaveCount(7);
  await diary.fill("仅保存在原文");
  await expect(page.locator(".mobileWeek .seven button")).toHaveCount(7);
  await diary.blur();
  await page.getByRole("button", { name: /AI 总结/ }).click();
  await expect(page.getByText("每日整理")).toBeVisible();
  await page.goto("/#/review?tab=week&week=2026-12-21");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  await page.getByLabel("周记正文").fill("我写的周记");
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.getByText("我写的周记")).toBeVisible();
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("1 天的 AI 整理稿");
    void dialog.accept();
  });
  await page.getByRole("button", { name: "用 AI 起稿", exact: true }).click();
  await expect(page.getByText("周记起稿", { exact: true })).toBeVisible();
  await expect(page.getByLabel("周记正文")).toHaveValue("我写的周记");
  expect(JSON.stringify(requests[1])).toContain("每日整理");
  expect(JSON.stringify(requests[1])).not.toContain("仅保存在原文");
  await page.getByRole("button", { name: "追加到周记" }).click();
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.locator(".weekExcerpt")).toContainText("周记起稿");
  await page.reload();
  await expect(page.locator(".weekExcerpt")).toContainText("周记起稿");
  await page.getByRole("link", { name: "我" }).click();
  const english = page.getByRole("button", { name: "English", exact: true });
  const chinese = page.getByRole("button", { name: "中文", exact: true });
  expect((await english.boundingBox())?.width).toBe(
    (await chinese.boundingBox())?.width,
  );
  expect((await english.boundingBox())?.height).toBe(
    (await chinese.boundingBox())?.height,
  );
  await english.click();
  await expect(
    page.getByText("Recently Deleted", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByText("Data and backups", { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Export backup" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Data and backups" }),
  ).toBeVisible();
});

test("monthly journal rows open their week and the selected entry", async ({
  page,
}) => {
  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("散步");
  await expect(page.locator(".statusBar")).toContainText("已自动保存");
  await page.goto("/#/review?tab=month");
  await page.getByLabel("回顾月份").fill("2026-12");
  await page
    .locator(".monthJournals")
    .getByText(/第52周/)
    .click();
  await expect(page).toHaveURL(/week=2026-12-21/);
  await page.locator(".weekEntries").getByText("散步").click();
  await expect(page.getByLabel("日记原文")).toHaveValue("散步");
});
