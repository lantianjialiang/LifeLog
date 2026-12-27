import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 320, height: 780 } });
test("nickname validation and local persistence, medal wall and detail navigation", async ({
  page,
}) => {
  await page.goto("/#/settings");
  const edit = page.getByRole("link", { name: "编辑个人资料" });
  await edit.click();
  const field = page.getByLabel("昵称", { exact: true });
  await field.fill("    ");
  const save = page.getByRole("button", { name: "保存", exact: true });
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  const photo = page.locator('input[type="file"]');
  await photo.setInputFiles("public/icon-192.png");
  const preview = page.getByAltText("头像预览");
  await expect(preview).toHaveAttribute("src", /^data:image/);
  await field.fill("  小蓝  ");
  await save.click();
  await page.reload();
  await expect(page.getByText("小蓝", { exact: true })).toBeVisible();
  await edit.click();
  await expect(preview).toHaveAttribute("src", /^data:image/);
  await page.getByText("恢复默认头像", { exact: true }).click();
  await expect(preview).not.toHaveAttribute("src", /^data:image/);
  await field.fill("放弃");
  await page.getByRole("link", { name: "取消", exact: true }).click();
  await expect(page.getByText("小蓝", { exact: true })).toBeVisible();
  await expect(page.locator(".medalLink")).toHaveText("0");
  await expect(page.locator(".meProfile img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  await expect(page.locator(".copyright")).not.toContainText("@");
  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("你好");
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  await page.goto("/#/settings");
  await page.locator(".medalLink").click();
  await expect(page.locator(".medalGrid a")).toHaveCount(24);
  const notes = page.locator(".medalNote p");
  await expect(notes).toHaveText([
    "勋章按当前日记和周记计算。",
    "早起和夜航以本机时区的首次记录时间为准。",
  ]);
  await expect(notes.first()).toHaveCSS("text-align", "center");
  await expect(notes.last()).toHaveCSS("text-align", "center");
  await expect(notes.first()).toBeVisible();
  await expect(notes.last()).toBeVisible();
  await page.getByText("千日长卷", { exact: true }).scrollIntoViewIfNeeded();
  await page.getByText("千日长卷", { exact: true }).click();
  await expect(page.locator(".medalDetail")).toContainText("1/1000");
  await page.locator(".medalBack").click();
  await expect(page.getByText("千日长卷", { exact: true })).toBeInViewport();
  await page.getByText("初见", { exact: true }).click();
  await expect(page.locator(".medalDetail")).toContainText("2026年12月23日");
  await page.locator(".medalBack").click();
  await page.getByText("七日之约", { exact: true }).click();
  await expect(page.locator(".medalDetail")).toContainText("1/7");
  await expect(page.locator(".medalDetail progress")).toHaveAttribute(
    "value",
    "1",
  );
  await page.goBack();
  await page.locator(".medalBack").click();
  await expect(page.locator(".meHome")).toBeVisible();
});
test("equal compact review cards with real five-digit totals", async ({
  page,
}) => {
  await page.goto("/#/today");
  await page.getByLabel("日记原文").fill("字".repeat(12345));
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  await page.goto("/#/review");
  const heights = [];
  for (const tab of ["周", "月", "年", "全部"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    const counts = page.locator('.figure[data-key="words"]');
    await expect(counts).toContainText("1.2万");
    for (const el of await page.locator(".figure").all()) {
      await expect(el).toHaveCSS("align-items", "center");
      await expect(el).toHaveCSS("text-align", "center");
    }
    heights.push((await page.locator(".figures").boundingBox())!.height);
    expect(
      await counts.locator("b").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    await counts.click();
    await expect(page.locator(".figurePanel .lineRow")).toHaveText([
      "原文字数12,345",
      "整理稿字数0",
    ]);
    await counts.click();
  }
  expect(Math.max(...heights)).toBeLessThanOrEqual(104);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
});

test("automatic update checks can be turned off", async ({ page }) => {
  await page.goto("/#/settings");
  const group = page.getByRole("group", { name: "自动检查更新" });
  await expect(group).toBeVisible();
  await group.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(
    group.getByRole("button", { name: "关闭", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(
    page
      .getByRole("group", { name: "自动检查更新" })
      .getByRole("button", { name: "关闭", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("details.licenseInfo")).toHaveCount(0);
  await expect(page.locator(".licenseInfo")).toContainText("MIT");
});

test("each prompt can be edited and reset independently", async ({ page }) => {
  await page.goto("/#/settings?panel=model");
  const section = page.locator(".model");
  await expect(section.locator("textarea")).toBeHidden();
  await section.getByText("提示词", { exact: true }).click();
  const purpose = section.getByRole("group", { name: "提示词用途" });
  await expect(purpose.getByRole("button")).toHaveCount(5);
  expect(
    await purpose.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  const input = section.locator("textarea");
  const reset = section.getByRole("button", { name: "恢复默认提示词" });
  const defaults = new Map<string, string>();

  for (const key of ["日记整理", "周总结", "月总结", "年总结", "全部总结"]) {
    await purpose.getByRole("button", { name: key, exact: true }).click();
    await expect(input).toHaveCount(1);
    const original = await input.inputValue();
    expect(original).not.toBe("");
    defaults.set(key, original);
    await input.fill("custom " + key);
    const textarea = (await input.boundingBox())!;
    const button = (await reset.boundingBox())!;
    expect(button.y - textarea.y - textarea.height).toBeGreaterThanOrEqual(10);
  }

  for (const [key, original] of defaults) {
    await purpose.getByRole("button", { name: key, exact: true }).click();
    await expect(input).toHaveValue("custom " + key);
    await reset.click();
    await expect(input).toHaveValue(original);
  }
});

test("today title returns to today's date after using the month picker", async ({
  page,
}) => {
  await page.goto("/#/today");
  const date = page.getByLabel("日记日期");
  const current = await date.inputValue();
  await date.fill("2024-02-29");
  await expect(page.locator(".mobileJournalMonth")).toContainText("2024年2月");
  await page.locator(".mobileJournalHome").click();
  await expect(date).toHaveValue(current);
});
