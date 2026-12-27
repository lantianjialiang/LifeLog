import { test, expect } from "@playwright/test";
import { generateDailySummary, mockDailySummary } from "./mock-daily-summary";
for (const width of [320, 1440])
  test("navigation " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/");

    for (const name of ["今日", "日历", "回顾", "我"]) {
      const link = page.getByRole("link", { name });
      await link.focus();
      await page.keyboard.press("Enter");
      if (width === 1440 && name === "今日") {
        await expect(page.locator(".dateHeader label")).toHaveText(
          /^\d{4}年\d{1,2}月\d{1,2}日 星期[日一二三四五六]今天$/,
        );
        await expect(page.locator(".headHome")).toHaveCount(0);
      } else if (name === "今日") {
        await expect(
          page.locator(".mobileJournal").getByRole("heading", { name }),
        ).toBeVisible();
      } else {
        await expect(
          page.getByRole("heading", { name: new RegExp("^" + name) }),
        ).toBeVisible();
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });
for (const width of [390, 1280])
  test("selected days and prompts " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    if (width === 390) {
      await expect(page.getByText("停笔后自动保存日记")).toBeVisible();
      await expect(page.getByLabel("日记原文")).toBeEditable();
      await expect(page.locator(".statusBar button")).toHaveCount(0);
      const diary = page.getByLabel("日记原文");
      await diary.fill("今天写了一句。");
      await expect(page.getByText("日记已保存")).toBeVisible();
      await diary.blur();
      await expect(page.getByRole("button", { name: /AI 总结/ })).toBeVisible();
    } else {
      const selected = page.locator(".seven [aria-pressed=true]");
      await expect(selected).toHaveCSS("background-color", "rgb(47, 85, 151)");
      await expect(page.locator(".topics")).toHaveCount(0);
      const mood = page.locator(".moodPicker summary");
      const calm = page.getByRole("button", { name: "平静", exact: true });
      await expect(calm).toBeHidden();
      await mood.click();
      await page.getByRole("button", { name: "开心", exact: true }).click();
      await expect(page.getByLabel("日记原文")).toHaveValue("心情：开心\n");
      await calm.click();
      await expect(page.getByLabel("日记原文")).toHaveValue("心情：平静\n");
      await calm.click();
      await expect(page.getByLabel("日记原文")).toHaveValue("");
      const date = page.getByLabel("日记日期");
      const today = await date.inputValue();
      await date.fill("2024-02-29");
      await expect(page.locator(".dateHeader label")).toContainText(
        "2024年2月29日 星期四",
      );
      await page.getByRole("button", { name: "回到今天" }).click();
      await expect(date).toHaveValue(today);
    }
    await page.getByRole("link", { name: "日历" }).click();
    await expect(page.locator(".dates [aria-pressed=true]")).toHaveCSS(
      "background-color",
      "rgb(47, 85, 151)",
    );
    await page.getByLabel("上个月").click();
    await page.locator(".dates button").first().click();
    await expect(page.locator(".calDetail h2")).toContainText("月1日");
  });

test.describe("mobile tab activation", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 402, height: 874 },
  });
  test("compact short entry and stable input viewport", async ({ page }) => {
    await page.goto("/");
    const diary = page.getByLabel("日记原文");
    await diary.fill("简短的日记");
    const writingHeight = await diary.evaluate((el) => el.clientHeight);
    expect(writingHeight).toBeGreaterThan(480);
    await diary.fill("比较长的日记内容。\n".repeat(80));
    expect(await diary.evaluate((el) => el.clientHeight)).toBe(writingHeight);
    expect(
      await diary.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeGreaterThan(0);
    await diary.fill("短日记");
    expect(await diary.evaluate((el) => el.clientHeight)).toBe(writingHeight);
    await diary.blur();
    await page.getByRole("link", { name: "我" }).tap();
    await page.getByText("AI 模型", { exact: true }).tap();
    await expect(page.getByLabel("API Key")).toBeVisible();
    await expect(page.getByLabel("系统提示词")).toBeHidden();
    await page.getByText("提示词", { exact: true }).tap();
    for (const label of ["模型名称", "API Base URL", "API Key", "系统提示词"]) {
      const field = page.getByLabel(label);
      await field.tap();
      await expect(field).toHaveCSS("font-size", "16px");
      await field.blur();
      expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
      expect(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  });
  test("the diary hides navigation and follows the caret above the keyboard", async ({
    page,
  }) => {
    await page.goto("/#/today");
    const diary = page.getByLabel("日记原文");
    const navigation = page.getByRole("navigation", { name: "主导航" });
    const lines = Array.from(
      { length: 70 },
      (_, index) => `日记第${index + 1}行`,
    );
    const entry = lines.join("\n");
    await diary.fill(entry);
    await expect(navigation).toBeVisible();
    const fullHeight = await diary.evaluate((el) => el.clientHeight);

    const visibleHeight = 440;
    const offsetTop = 60;
    await page.evaluate(
      ({ visibleHeight, offsetTop }) => {
        const viewport = window.visualViewport!;
        Object.defineProperties(viewport, {
          height: { configurable: true, value: visibleHeight },
          offsetTop: { configurable: true, value: offsetTop },
        });
        viewport.dispatchEvent(new Event("resize"));
        viewport.dispatchEvent(new Event("scroll"));
      },
      { visibleHeight, offsetTop },
    );

    await expect(navigation).toBeHidden();
    const header = page.locator(".mobileJournalHeader");
    await expect
      .poll(async () => (await header.boundingBox())!.y)
      .toBeGreaterThanOrEqual(offsetTop - 1);
    await expect
      .poll(() =>
        diary.evaluate(
          (el, keyboardTop) =>
            Math.abs(el.getBoundingClientRect().bottom - keyboardTop),
          offsetTop + visibleHeight,
        ),
      )
      .toBeLessThanOrEqual(1);
    const keyboardHeight = await diary.evaluate((el) => el.clientHeight);
    expect(keyboardHeight).toBeGreaterThan(60);
    expect(keyboardHeight).toBeLessThan(fullHeight);

    await diary.evaluate((el: HTMLTextAreaElement) => {
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = 0;
    });
    await page.keyboard.press("x");
    await expect(diary).toHaveValue(entry + "x");
    await expect
      .poll(() =>
        diary.evaluate(
          (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
        ),
      )
      .toBeLessThanOrEqual(2);

    const earlierPosition = "日记第1行\n日记第2行".length;
    await diary.evaluate((el: HTMLTextAreaElement, position) => {
      el.setSelectionRange(position, position);
    }, earlierPosition);
    await page.keyboard.press("y");
    await expect(diary).toHaveValue(
      entry.slice(0, earlierPosition) +
        "y" +
        entry.slice(earlierPosition) +
        "x",
    );
    await expect
      .poll(() =>
        diary.evaluate((el) => {
          const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
          const secondLineCenter = lineHeight * 1.5 - el.scrollTop;
          return secondLineCenter >= 0 && secondLineCenter <= el.clientHeight;
        }),
      )
      .toBe(true);
    await expect(header.getByLabel("更多")).toBeInViewport();

    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Reflect.deleteProperty(viewport, "height");
      Reflect.deleteProperty(viewport, "offsetTop");
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(navigation).toBeVisible();
  });
  test("one navigation per tap even when no click follows", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByLabel("日记原文").fill("测试草稿");
    await page.getByLabel("日记原文").blur();
    await page.evaluate(() => {
      document.querySelector("nav")!.addEventListener(
        "click",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
        },
        true,
      );
    });
    const initial = await page.evaluate(() => history.length);
    for (const [id, name] of [
      ["calendar", "日历"],
      ["review", "回顾"],
      ["settings", "我"],
      ["today", "今日"],
    ] as const) {
      await page.getByRole("link", { name, exact: true }).tap();
      await expect(page.locator("main." + id)).toBeVisible();
      await expect(page).toHaveURL(new RegExp("#/" + id + "$"));
    }
    expect(await page.evaluate(() => history.length)).toBe(initial + 4);
    await expect(page.getByLabel("日记原文")).toHaveValue("测试草稿");
  });
  test("read and edit a saved summary without cancelling the original", async ({
    page,
  }) => {
    await mockDailySummary(page, "初版整理稿");
    await page.goto("/");
    const diary = page.getByLabel("日记原文");
    await diary.fill("原文");
    const summary = page.getByLabel("AI 总结");
    const open = page.getByRole("button", {
      name: /AI 总结/,
    });
    await diary.blur();
    await open.tap();
    await generateDailySummary(page);
    await page.getByRole("button", { name: /返回/ }).tap();
    for (const content of ["日记总结内容。".repeat(80), "修改后的总结"]) {
      await diary.blur();
      await open.tap();
      await page.locator(".summaryCard .reading").tap();
      await summary.fill(content);
      await summary.blur();
      await expect(
        page.locator(".dailyDraftHeading [role='status']"),
      ).toHaveText("AI 总结已保存");
      await expect(
        page.getByRole("button", { name: "原文", exact: true }),
      ).toHaveCount(0);
      await page.reload();
      await expect(diary).toHaveValue("原文");
    }
    await diary.fill("新原文");
    await diary.blur();
    await open.tap();
    await expect(page.getByText("原文已修改")).toBeVisible();
    await expect(page.locator(".reading")).toHaveText("修改后的总结");
    await page.getByRole("button", { name: /返回/ }).tap();
    await expect(page.getByRole("textbox", { name: "日记原文" })).toHaveValue(
      "新原文",
    );
  });
});
test("persistence request and offline license", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "storage", {
      value: {
        persisted: () => Promise.resolve(false),
        persist: () => Promise.resolve(true),
      },
    });
  });
  await page.goto("/#/settings");
  await page.getByText("数据与备份", { exact: true }).click();
  await expect(page.getByText(/已启用持久化存储/)).toBeVisible();
  await page.goto("/#/settings");
  await expect(page.locator(".meAboutRow a")).toHaveCount(0);
  await expect(page.locator(".copyright")).toContainText("lantianjialiang");
  await expect(page.locator(".licenseInfo")).toContainText("MIT");
  await expect(page.locator("details.licenseInfo")).toHaveCount(0);
});
test("English today shows a valid month in the header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.locator(".mobileJournalMonth")).toHaveText(
    /^[A-Z][a-z]{2} \d{4}$/,
  );
});
test("review word counts stay on one line on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("日记原文").fill("数字");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/review");
  await page.getByRole("button", { name: "月", exact: true }).click();
  const words = page.locator('.figure[data-key="words"] b');
  await expect(words).toHaveText("原文 2 字");
  await words.evaluate((el) => {
    el.textContent = "原文 4628 字";
  });
  expect(
    await words.evaluate((el) => el.getBoundingClientRect().height),
  ).toBeLessThan(26);
  expect(
    await page
      .locator('.figure[data-key="words"] small')
      .evaluate((el) => el.getBoundingClientRect().height),
  ).toBeLessThan(20);
});
test("appearance toggle switches dark mode and status bar color", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "深色", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    "content",
    "#111318",
  );
  await expect(
    page.locator('meta[name="apple-mobile-web-app-status-bar-style"]'),
  ).toHaveAttribute("content", "black-translucent");
  await expect(page.locator("main.settings")).toHaveCSS(
    "background-color",
    "rgb(17, 19, 24)",
  );
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "浅色", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(
    page.locator('meta[name="apple-mobile-web-app-status-bar-style"]'),
  ).toHaveAttribute("content", "default");
  // 明确选过之后，系统外观变化不再覆盖
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("appearance offers only light and dark and defaults to light even on a dark OS", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/#/settings");
  await expect(page.locator(".themeSwitch button")).toHaveCount(2);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "浅色", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("appearance, interface style and language are independent inline choices", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/#/settings");
  const choice = (name: string) =>
    page.getByRole("button", { name, exact: true });
  for (const [theme, label] of [
    ["dark", "深色"],
    ["light", "浅色"],
  ] as const) {
    await choice(label).click();
    for (const [style, title] of [
      ["plain", "朴素"],
      ["colorful", "彩色"],
    ] as const) {
      await choice(title).click();
      await expect(page).toHaveURL(/#\/settings$/);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("html")).toHaveAttribute("data-style", style);
      await expect(choice(title)).toHaveAttribute("aria-pressed", "true");
      expect(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  }
  await choice("深色").click();
  await choice("朴素").click();
  await choice("English").click();
  await page.reload();
  await expect(choice("Plain")).toHaveAttribute("aria-pressed", "true");
  await expect(choice("Dark")).toHaveAttribute("aria-pressed", "true");
  await choice("中文").click();
  await expect(choice("深色")).toHaveAttribute("aria-pressed", "true");
  await expect(choice("朴素")).toHaveAttribute("aria-pressed", "true");
});
test("long diary keeps save status and actions above the writing area", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/today");
  const diary = page.getByLabel("日记原文");
  await diary.fill("日记长文。".repeat(400));
  const status = page.locator(".statusBar");
  await expect(status).toContainText("日记已保存");
  await expect(status).toContainText("2000");
  const main = page.locator("main");
  await diary.evaluate((el) => (el.scrollTop = 0));
  expect((await status.boundingBox())!.y).toBeLessThan(
    (await diary.boundingBox())!.y,
  );
  const header = page.locator(".mobileJournalHeader");
  const headerTop = (await header.boundingBox())!.y;
  await diary.evaluate((el) => (el.scrollTop = 600));
  await expect
    .poll(() => diary.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(500);
  expect(await main.evaluate((el) => el.scrollTop)).toBeLessThanOrEqual(1);
  await expect(status).toBeInViewport();
  expect((await header.boundingBox())!.y).toBeCloseTo(headerTop);
  await expect(page.getByRole("button", { name: /AI 总结/ })).toBeInViewport();
  const menu = page.getByLabel("更多");
  await expect(menu).toBeInViewport();
  await menu.click();
  await expect(page.getByText("删除", { exact: true })).toBeInViewport();
  await expect(page.getByRole("button", { name: /编辑原文/ })).toHaveCount(0);
});

test("deleting during autosave keeps the latest original in trash", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/today?day=2026-12-23");
  const diary = page.getByLabel("日记原文");
  await diary.fill("原文");
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  await diary.fill("最后一次修改");
  await page.getByLabel("更多").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByText("删除", { exact: true }).click();
  await expect(diary).toHaveValue("");
  await page.getByRole("link", { name: "我", exact: true }).click();
  await page.getByText("最近删除", { exact: true }).click();
  await page.getByText("恢复", { exact: true }).click();
  await expect(page.getByText("暂无已删除的日记")).toBeVisible();
  await page.goto("/#/today?day=2026-12-23");
  await expect(diary).toHaveValue("最后一次修改");
});
