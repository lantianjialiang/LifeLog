import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("the four desktop home pages share the review page's left-aligned frame", async ({
  page,
}) => {
  for (const width of [900, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const entries = [
      ["/#/review", ".recap"],
      ["/#/today", ".todayWorkspace"],
      ["/#/calendar", ".calendarGrid"],
      ["/#/settings", ".meHome"],
    ] as const;
    let reference;
    for (const [url, selector] of entries) {
      await page.goto(url);
      const content = page.locator(selector);
      await expect(content).toBeVisible();
      const box = (await content.boundingBox())!;
      if (!reference) reference = box;
      expect(Math.abs(box.x - reference.x)).toBeLessThan(1);
      expect(Math.abs(box.width - reference.width)).toBeLessThan(1);
    }
    if (width === 1440) expect(reference?.width).toBe(760);
  }
});

test("desktop diary keeps its date above the editor and its tools together", async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem("lifelog-just-updated", "1"),
  );
  for (const width of [881, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/#/today?day=2024-02-29");
    await expect(page.getByLabel("日记原文")).toBeVisible();
    const title = await page.locator(".dateHeader").boundingBox();
    const editor = await page.locator(".composer").boundingBox();
    const week = await page.locator(".todayTools .week").boundingBox();
    const summary = await page
      .locator(".todayTools .summaryCard")
      .boundingBox();
    expect(editor!.y).toBeGreaterThan(title!.y + title!.height);
    expect(Math.abs(editor!.y - week!.y)).toBeLessThan(2);
    expect(summary!.y - week!.y - week!.height).toBeLessThan(24);
    expect(summary!.x).toBeGreaterThan(editor!.x + editor!.width);
  }
});

test("mobile search keeps text clear of its icon and backup fields avoid zoom-size text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#/calendar");
  const search = page.getByRole("searchbox");
  await search.fill("Alpha 2026");
  const input = (await search.boundingBox())!;
  const icon = (await page
    .locator(".calendarSearch .actionIcon")
    .boundingBox())!;
  const inset = await search.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).paddingInlineStart),
  );
  expect(input.x + inset - icon.x - icon.width).toBeGreaterThanOrEqual(4);
  await page.goto("/#/settings?panel=backup");
  await expect(page.getByLabel("压缩密码")).toHaveCSS("font-size", "16px");
  await expect(page.getByRole("link", { name: "紧急导出" })).toBeVisible();
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("emergency export keeps its primary action reachable on a dark, narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/recovery.html");
  await expect(
    page.getByRole("heading", { name: "紧急导出日记" }),
  ).toBeVisible();
  const exportButton = page.getByRole("button", { name: "准备紧急备份" });
  await expect(exportButton).toBeEnabled();
  await expect(exportButton).toBeInViewport();
  expect((await exportButton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(17, 19, 24)",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
