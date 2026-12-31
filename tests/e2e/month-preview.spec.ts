import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });

test("review keeps entry text private and shows model connection only in editors", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("窗外的雨停了。");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review?tab=month&month=2024-02");
  for (const name of ["月", "年", "全部"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("link", { name: "连接 AI 模型", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("窗外的雨停了。")).toHaveCount(0);
    await expect(page.getByText("读全文")).toHaveCount(0);
  }
  await page.goto("/#/review?tab=week&week=2024-02-26");
  await expect(
    page.getByRole("link", { name: "连接 AI 模型", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  const connect = page.getByRole("link", { name: "连接 AI 模型", exact: true });
  const weekEntries = page.getByRole("button", { name: "本周日记" });
  await expect(connect).toHaveCSS("padding-inline-start", "12px");
  await expect(weekEntries).toHaveCSS("padding-inline-end", "12px");
  const idleBackground = await weekEntries.evaluate(
    (control) => getComputedStyle(control).backgroundColor,
  );
  await weekEntries.click();
  await expect(weekEntries).toHaveAttribute("aria-expanded", "true");
  await connect.hover();
  await expect(weekEntries).not.toHaveCSS("background-color", idleBackground);
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await page.getByRole("button", { name: "月", exact: true }).click();
  await page.getByLabel("回顾月份").fill("2024-02");
  await page.getByRole("button", { name: "写月记", exact: true }).click();
  await expect(connect).toHaveCSS("padding-inline-end", "12px");
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  await page.getByRole("button", { name: "月", exact: true }).click();
  await page.getByLabel("回顾月份").fill("2024-03");
  await page.getByRole("link", { name: "2024-03-19" }).click();
  await expect(page).toHaveURL(/today\?day=2024-03-19$/);
  await expect(page.getByLabel("日记原文")).toHaveValue("");
});

test("review pages keep a consistent gap between visible sections", async ({
  page,
}) => {
  await page.goto("/#/today?day=2026-12-26");
  await page.getByLabel("日记原文").fill("测试留白");
  await expect(page.getByText("日记已保存")).toBeVisible();
  for (const url of [
    "/#/review?tab=week&week=2026-12-21",
    "/#/review?tab=month&month=2026-12",
    "/#/review?tab=year&month=2026-12",
    "/#/review?tab=all",
  ]) {
    await page.goto(url);
    await expect(page.locator(".period")).toBeVisible();
    await expect(page.locator(".rhythm")).toBeVisible();
    await expect(page.locator(".periodActions")).toBeHidden();
    const stack = page.locator(".weeklyReview, .periodContent");
    for (const [width, gap] of [
      [390, 12],
      [881, 16],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      if (url.includes("tab=week"))
        await expect(
          page.locator(
            width === 390 ? ".weeklyReview > .summaryBlock" : ".weeklyDetails",
          ),
        ).toBeVisible();
      const gaps = await stack.evaluate((element) => {
        const boxes = [...element.children]
          .map((child) => child.getBoundingClientRect())
          .filter((box) => box.height > 0);
        return boxes
          .slice(1)
          .map((box, index) => box.top - boxes[index]!.bottom);
      });
      expect(gaps.length).toBeGreaterThanOrEqual(2);
      for (const sectionGap of gaps) expect(sectionGap).toBeCloseTo(gap);
    }
  }
});

test("daily and review editor menus share the same size", async ({ page }) => {
  await page.goto("/#/today?day=2026-12-26");
  await page.getByLabel("日记原文").fill("测试菜单");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.getByLabel("更多", { exact: true }).click();
  const daily = (await page.locator("details.more[open] > div").boundingBox())!;
  const dailyFont = await page
    .locator("details.more[open] > div button")
    .first()
    .evaluate((node) => getComputedStyle(node).fontSize);
  await page.goto("/#/review?tab=week&week=2026-12-21");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  await page.getByLabel("更多", { exact: true }).click();
  const weekly = (await page
    .locator("details.more[open] > div")
    .boundingBox())!;
  const weeklyFont = await page
    .locator("details.more[open] > div button")
    .first()
    .evaluate((node) => getComputedStyle(node).fontSize);
  expect(weekly.width).toBe(daily.width);
  expect(weekly.height).toBe(daily.height);
  expect(weeklyFont).toBe(dailyFont);
});

test("review editors fill the visible area without a forced minimum height", async ({
  page,
}) => {
  await page.goto("/#/review?tab=week&week=2026-12-21");
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  const field = page.getByLabel("周记正文");
  await field.fill("一二三");
  const minHeight = await field.evaluate(
    (node) => getComputedStyle(node).minHeight,
  );
  expect(minHeight).toBe("0px");
  const gap = await page.evaluate(() => {
    const scroll = document
      .querySelector(".reviewDraftScroll")!
      .getBoundingClientRect();
    const main = document.querySelector("main.review")!.getBoundingClientRect();
    return Math.abs(scroll.bottom - main.bottom);
  });
  expect(gap).toBeLessThan(1);
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await page.getByRole("button", { name: "月", exact: true }).click();
  await page.getByRole("button", { name: "写月记", exact: true }).click();
  const monthly = page.getByLabel("月记正文");
  await monthly.fill("一二三");
  expect(
    await monthly.evaluate((node) => getComputedStyle(node).minHeight),
  ).toBe("0px");
});
