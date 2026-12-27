import { test, expect } from "@playwright/test";
import { generateDailySummary, mockDailySummary } from "./mock-daily-summary";
test("draft, edit, offline and search", async ({ page, context }) => {
  await page.goto("/");
  const input = page.getByLabel("日记原文");
  await input.fill("合成记录🌱");
  await expect(page.getByText("草稿已保存 · 尚未写入日记")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(input).toHaveValue("合成记录🌱");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  await expect(input).toHaveValue("合成记录🌱");
  await input.fill("取消这次编辑");
  await page.getByText("取消修改").click();
  await expect(input).toHaveValue("合成记录🌱");
  await input.fill("第二版🌱");
  await page.getByText("保存修改").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.getByText("日历", { exact: true }).last().click();
  await page.getByRole("searchbox").fill("🌱");
  await expect(page.locator(".row")).toHaveCount(1);
});
test("switch weeks and show tags from real saved summaries", async ({
  page,
}) => {
  await mockDailySummary(page, "## 标签\n阅读、散步");
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("下一周").click();
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-03-07");
  await page.getByLabel("上一周").click();
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-02-29");
  await page.getByLabel("日记原文").fill("测试文字");
  await page.getByText("保存日记").click();
  await generateDailySummary(page);
  await page.getByRole("link", { name: "回顾" }).click();
  await page.getByText("月", { exact: true }).click();
  await page.getByLabel("回顾月份").fill("2024-02");
  await expect(page.locator(".figure b")).toHaveText([
    "1 天",
    "原文 4 字",
    "1 天",
  ]);
  await expect(page.getByRole("button", { name: /#阅读/ })).toBeVisible();
  await page.getByLabel("回顾月份").fill("2024-03");
  await expect(page.locator(".figureRow")).toHaveCount(0);
  await expect(page.getByText("暂无记录")).toBeVisible();
});
test("calendar continue editing loads saved text", async ({ page }) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("日历回带内容");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.getByRole("link", { name: "日历", exact: true }).click();
  await page.getByLabel("月份").fill("2024-02");
  await page.getByRole("button", { name: "2024-02-29" }).click();
  await page.getByRole("link", { name: "继续编辑" }).click();
  const editor = page.getByLabel("日记原文");
  await expect(editor).toHaveValue("日历回带内容");
  await expect(editor).toBeFocused();
});
test("short home content stays at top and latest changes persist", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/");
  const input = page.getByLabel("日记原文");
  await expect(input).toBeVisible();
  expect(
    await page
      .locator(".mobileJournalHeader")
      .evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          el.closest("main")!.getBoundingClientRect().top,
      ),
  ).toBeLessThan(24);
  for (let i = 1; i <= 5; i++) {
    await input.fill("版本" + i);
    await expect(page.getByText("日记已保存")).toBeVisible();
    await expect(input).toHaveValue("版本" + i);
  }
  await input.blur();
  await page.getByRole("button", { name: /AI 总结/ }).click();
  await expect(page.locator(".dailyDraftHeading .dateTitle")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "原文", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "连接 AI 模型", exact: true }),
  ).toBeVisible();
  await page.getByLabel("更多").click();
  await expect(page.locator(".more button")).toHaveText(["复制", "删除"]);
  await page.reload();
  await expect(input).toHaveValue("版本5");
});

test("long counts remain readable on narrow screens", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("日记原文").fill("数字");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review");
  await page.getByText("月", { exact: true }).click();
  const counts = page.locator(".figure b");
  await expect(counts).toHaveCount(3);
  await counts.evaluateAll((els) => {
    for (const el of els) {
      el.style.fontSize = "14px";
      el.textContent = "12345678";
    }
  });
  for (const width of [320, 375, 402, 900, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await counts.evaluateAll((els) =>
        Math.max(...els.map((el) => el.scrollWidth - el.clientWidth)),
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});
test("search highlights context in diary and summary, newest first", async ({
  page,
}) => {
  await mockDailySummary(page, "摘要".repeat(90) + "总结里有🌱a+b，🌱A+B");
  const input = page.getByLabel("日记原文");
  for (const day of ["2024-02-01", "2024-03-01"]) {
    await page.goto("/#/today?day=" + day);
    await input.fill(
      day === "2024-02-01"
        ? "开头".repeat(100) + "前面 🌱A+B 后面"
        : "其他内容",
    );
    await page.getByText("保存日记").click();
    await expect(page.getByText("日记已保存")).toBeVisible();
  }
  await generateDailySummary(page);
  await page.getByRole("link", { name: "日历" }).click();
  const search = page.getByRole("searchbox");
  await search.fill("🌱a+b");
  await expect(page.locator(".searchSummary")).toHaveText(
    "命中 2 天 · 2 条结果",
  );
  await expect(page.locator(".row b")).toHaveText(["2024-03-01", "2024-02-01"]);
  await expect(page.locator(".row small")).toHaveText(["AI 总结", "原文"]);
  await expect(page.locator(".row mark")).toHaveText([
    "🌱a+b",
    "🌱A+B",
    "🌱A+B",
  ]);
  await expect(page.locator(".row").last()).toContainText("前面 🌱A+B 后面");
  await search.fill("2024-03");
  await expect(page.locator(".row mark")).toHaveText("2024-03");
  await expect(page.locator(".row small")).toHaveText("日期");
});
test("search shows original, summary and draft hits for the same day", async ({
  page,
}) => {
  await mockDailySummary(page, "琥珀总结");
  await page.goto("/#/today?day=2024-05-01");
  const input = page.getByLabel("日记原文");
  await input.fill("琥珀原文");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  await generateDailySummary(page);
  await input.fill("琥珀草稿");
  await expect(page.getByText("草稿已保存 · 尚未写入日记")).toBeVisible();
  await page.getByRole("link", { name: "日历", exact: true }).click();
  await page.getByRole("searchbox").fill("琥珀");
  await expect(page.locator(".searchSummary")).toHaveText(
    "命中 1 天 · 3 条结果",
  );
  await expect(page.locator(".row small")).toHaveText([
    "原文",
    "AI 总结",
    "草稿",
  ]);
});

test("future dates are disabled and the open menu icon is centered", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2025-01-15T12:00:00"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/today");
  await expect(page.getByLabel("2025-01-16")).toBeDisabled();
  await expect(page.getByLabel("下一周")).toBeDisabled();
  const date = page.getByLabel("日记日期");
  await expect(date).toHaveAttribute("max", "2025-01-15");
  await date.fill("2025-01-16");
  await expect(date).toHaveValue("2025-01-15");
  await page.getByLabel("日记原文").fill("今天的内容");
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  const menu = page.getByLabel("更多");
  await menu.click();
  await expect(page.getByText("删除", { exact: true })).toBeVisible();
  const box = (await menu.boundingBox())!,
    icon = (await menu.locator("svg").boundingBox())!;
  expect(
    Math.abs(icon.x + icon.width / 2 - box.x - box.width / 2),
  ).toBeLessThan(1);
  expect(
    Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2),
  ).toBeLessThan(1);
  await page.goto("/#/today?day=2025-01-16");
  await expect(page.getByText("未来日期暂不能写日记。")).toBeVisible();
  await expect(page.locator("textarea")).toHaveCount(0);
});
