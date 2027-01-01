import { generateDailySummary, mockDailySummary } from "./mock-daily-summary";
import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
test("weekly editor previews diary inline and returns without leaving", async ({
  page,
}) => {
  await page.goto("/#/today?day=2026-12-21");
  await page.getByLabel("日记原文").fill("周一的长日记。".repeat(100));
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("本周某天原文");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review?tab=week&week=2026-12-21&mode=write");
  const editor = page.getByLabel("周记正文");
  await editor.fill("这周的草稿");
  await editor.evaluate((el: HTMLTextAreaElement) =>
    el.setSelectionRange(2, 2),
  );
  await page.getByRole("button", { name: "本周日记" }).click();
  await expect(page.locator(".weekDayView")).toContainText("本周某天原文");
  await expect(page.getByRole("button", { name: /12月22日/ })).toBeDisabled();
  await page.getByRole("button", { name: /12月21日/ }).click();
  await expect(page.locator(".weekDayView")).toContainText("周一的长日记");
  expect(
    await page
      .locator(".weekDayView")
      .evaluate((el) => el.scrollHeight > el.clientHeight),
  ).toBe(true);
  await page.getByRole("button", { name: /12月23日/ }).click();
  await expect(page.locator(".weekDayView")).toContainText("本周某天原文");
  await expect(page).toHaveURL(/mode=write/);
  await page.getByRole("button", { name: "返回周记" }).click();
  await expect(page.locator(".weekDayView")).toHaveCount(0);
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("这周的草稿");
  await expect(editor).toHaveJSProperty("selectionStart", 2);
});
test("weekly journal keeps manual edits and settings honor the saved language", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    const messages = route.request().postDataJSON().messages;
    requests.push(JSON.parse(messages[1].content));
    if (requests.length === 2) {
      await route.fulfill({
        status: 500,
        headers: { "access-control-allow-origin": "*" },
      });
      return;
    }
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
  await page.getByRole("button", { name: "生成总结", exact: true }).click();
  await expect(page.getByText("每日整理")).toBeVisible();
  await page.goto("/#/review?tab=week&week=2026-12-21");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  await page.getByLabel("周记正文").fill("我写的周记");
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.getByText("我写的周记")).toBeVisible();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await expect(page.locator(".journalEditor [role=status]")).toContainText(
    "5 字",
  );
  await expect(page.locator(".weeklyBody")).toHaveText("我写的周记");
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.locator(".reviewExcerpt")).toContainText("我写的周记");
  await page.reload();
  await expect(page.locator(".reviewExcerpt")).toContainText("我写的周记");
  await page.evaluate(() => localStorage.setItem("lifelog-language", "en"));
  await page.goto("/#/settings");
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

test("weekly journal menu deletes the journal", async ({ page }) => {
  await page.goto("/#/review?tab=week&week=2026-12-21");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  await page.getByLabel("周记正文").fill("要删掉的周记");
  await page.getByLabel("更多").click();
  await expect(page.locator(".more button")).toHaveText(["复制", "删除"]);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.getByText("本周暂无记录。")).toBeVisible();
  await page.reload();
  await expect(page.getByText("本周暂无记录。")).toBeVisible();
});

test("weekly overview organizes missing drafts from the daily recaps row", async ({
  page,
}) => {
  await mockDailySummary(page, "整理后的日记");
  for (const day of ["2024-02-28", "2024-02-29"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("原文 " + day);
    await expect(page.getByText("日记已保存")).toBeVisible();
  }
  await page.goto("/#/review?tab=week&week=2024-02-26");
  await page.getByRole("button", { name: "写周记" }).click();
  await page.getByLabel("周记正文").fill("周记预览");
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  const organize = page.getByRole("button", { name: "全部整理（2 天）" });
  await expect(page.locator(".reviewExcerpt")).toContainText("周记预览");
  await expect(organize).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await organize.click();
  await expect(page.locator(".weeklyReview").getByRole("status")).toHaveText(
    "已整理 2 天",
  );
  await expect(organize).toHaveCount(0);
  await page.goto("/#/today?day=2024-02-29&summary=1");
  await expect(page.locator(".summaryCard")).toContainText("整理后的日记");
});

test("monthly calendar week numbers open their week and the selected entry", async ({
  page,
}) => {
  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("散步");
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  await page.goto("/#/review?tab=month&month=2027-01");
  const rhythm = page.locator(".rhythm");
  await expect(page.getByRole("heading", { name: "本月周记" })).toHaveCount(0);
  await expect(rhythm.getByRole("link", { name: /第\d+周/ })).toHaveCount(5);
  await rhythm.getByRole("link", { name: "第53周" }).click();
  await expect(page).toHaveURL(/week=2026-12-28/);
  await page.goBack();
  await page.getByRole("button", { name: "上个月" }).click();
  await rhythm.getByRole("link", { name: "第52周" }).click();
  await expect(page).toHaveURL(/week=2026-12-21/);
  await expect(page.locator(".weekEntries")).toHaveCount(0);
  // 周记页不再有「每日整理」一栏，直接用节奏条跳到某一天。
  await page.getByRole("link", { name: "2026-12-23", exact: true }).click();
  await expect(page).toHaveURL(/day=2026-12-23/);
});

test("mobile week review shows themes from daily summaries", async ({
  page,
}) => {
  await mockDailySummary(
    page,
    "## 20261221\n\n整理后的正文\n\n## 标签\n\n阿琴、电影",
  );
  for (const day of ["2026-12-21", "2026-12-22"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("日记原文 " + day);
    await page.getByLabel("日记原文").blur();
    await page.getByRole("button", { name: /AI 总结/ }).click();
    await generateDailySummary(page);
  }
  await page.goto("/#/review?tab=week&week=2026-12-21");
  const themes = page.locator(".themes");
  await expect(themes).toBeVisible();
  await expect(themes.getByRole("heading", { name: "主题" })).toBeVisible();
  await expect(themes.locator(".chips button")).toHaveCount(2);
  await expect(
    themes.locator(".chips button", { hasText: "#阿琴" }),
  ).toContainText("2");
  await expect(
    themes.locator(".chips button", { hasText: "#电影" }),
  ).toContainText("2");
});

test("week and month/year reviews show themes on mobile and desktop", async ({
  page,
}) => {
  await mockDailySummary(
    page,
    "## 20261221\n\n整理后的正文\n\n## 标签\n\n阿琴、电影",
  );
  for (const day of ["2026-12-21", "2026-12-22"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("日记原文 " + day);
    await page.getByLabel("日记原文").blur();
    await page.getByRole("button", { name: /AI 总结/ }).click();
    await generateDailySummary(page);
  }
  const tabs = [
    "tab=week&week=2026-12-21",
    "tab=month&month=2026-12",
    "tab=year&month=2026-12",
    "tab=all&month=2026-12",
  ];
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1100, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    for (const tab of tabs) {
      await page.goto("/#/review?" + tab);
      const themes = page.locator(".themes");
      await expect(themes).toBeVisible();
      await expect(themes).toContainText("#阿琴");
    }
  }
});
