import { test, expect } from "@playwright/test";
for (const width of [320, 1440])
  test("navigation " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/");

    for (const name of ["今日", "日历", "回顾", "我"]) {
      const link = page.getByRole("link", { name });
      await link.focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("heading", { name: new RegExp("^" + name) }),
      ).toBeVisible();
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
      await expect(page.getByText("内容会自动保存")).toBeVisible();
      await expect(page.getByLabel("日记原文")).toBeEditable();
      await expect(page.locator(".statusBar button")).toHaveCount(0);
      const diary = page.getByLabel("日记原文");
      await diary.fill("今天写了一句。");
      await expect(page.getByText(/已自动保存/)).toBeVisible();
      await diary.blur();
      await expect(page.getByRole("button", { name: /AI 总结/ })).toBeVisible();
    } else {
      const selected = page.locator(".seven [aria-pressed=true]");
      await expect(selected).toHaveCSS("background-color", "rgb(47, 85, 151)");
      await expect(page.locator(".composer h2")).toHaveText("今天过得怎么样？");
      await expect(page.locator(".topics")).toHaveCount(0);
      await page.getByText("开心", { exact: true }).click();
      await page.getByText("平静", { exact: true }).click();
      await expect(page.getByLabel("日记原文")).toHaveValue("心情：平静\n");
      await page.getByText("平静", { exact: true }).click();
      await expect(page.getByLabel("日记原文")).toHaveValue("");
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
    expect(await diary.evaluate((el) => el.clientHeight)).toBeGreaterThan(480);
    await diary.fill("比较长的日记内容。".repeat(80));
    expect(await diary.evaluate((el) => el.clientHeight)).toBeGreaterThan(320);
    expect(
      await diary.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeLessThanOrEqual(1);
    await diary.fill("短日记");
    expect(await diary.evaluate((el) => el.clientHeight)).toBeGreaterThan(480);
    await diary.blur();
    await page.getByRole("link", { name: "我" }).tap();
    await page.getByText("AI 模型", { exact: true }).tap();
    const advanced = page.getByText(/高级设置/);
    await expect(page.getByLabel("API Key")).toBeHidden();
    await advanced.tap();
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
    await page.goto("/");
    const diary = page.getByLabel("日记原文");
    await diary.fill("原文");
    const summary = page.getByLabel("AI 总结");
    const open = page.getByRole("button", {
      name: /AI 总结/,
    });
    for (const content of ["日记总结内容。".repeat(80), "修改后的总结"]) {
      await diary.blur();
      await open.tap();
      await page.getByRole("button", { name: "编辑", exact: true }).tap();
      await summary.fill(content);
      const done = page.getByRole("button", { name: "完成" });
      await expect(done).toBeInViewport();
      expect((await done.boundingBox())!.y).toBeGreaterThan(
        (await summary.boundingBox())!.y,
      );
      await done.tap();
      await expect(page.locator(".reading")).toHaveText(content);
      await page.reload();
      await expect(diary).toHaveValue("原文");
    }
    await diary.fill("新原文");
    await diary.blur();
    await open.tap();
    await expect(page.getByText(/整理稿可更新/)).toBeVisible();
    await expect(page.locator(".reading")).toHaveText("修改后的总结");
    await page.getByText("原文", { exact: true }).tap();
    await expect(page.locator(".prose")).toHaveText("新原文");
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
  await page.goto("/#/settings?panel=about");
  await expect(page.locator(".copyright")).toContainText("lantianjialiang");
  await page.getByText("开源许可").click();
  await expect(page.locator(".about details p")).toContainText("MIT License");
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
  await expect(page.getByText(/已自动保存/)).toBeVisible();
  await page.goto("/#/review");
  const words = page.locator('.figure[data-key="words"] b');
  await words.evaluate((el) => {
    el.textContent = "4628 · 1849";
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
  await expect(status).toContainText("已自动保存");
  await expect(status).toContainText("2000");
  const main = page.locator("main");
  await main.evaluate((el) => (el.scrollTop = 0));
  expect((await status.boundingBox())!.y).toBeLessThan(
    (await diary.boundingBox())!.y,
  );
  await main.evaluate((el) => (el.scrollTop = 600));
  await expect
    .poll(() => main.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(500);
  await expect(status).toBeInViewport();
  await expect(page.getByRole("button", { name: /AI 总结/ })).toBeInViewport();
  const menu = page.getByLabel("更多");
  await expect(menu).toBeInViewport();
  await menu.click();
  await expect(page.getByText("删除日记", { exact: true })).toBeInViewport();
  await page.getByRole("button", { name: /编辑原文/ }).click();
  await expect(diary).toBeFocused();
});

test("deleting during autosave keeps the latest original in trash", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/today?day=2026-12-23");
  const diary = page.getByLabel("日记原文");
  await diary.fill("原文");
  await expect(page.locator(".statusBar")).toContainText("已自动保存");
  await diary.fill("最后一次修改");
  await page.getByLabel("更多").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByText("删除日记", { exact: true }).click();
  await expect(diary).toHaveValue("");
  await page.getByRole("link", { name: "我", exact: true }).click();
  await page.getByText("最近删除", { exact: true }).click();
  await page.getByText("恢复", { exact: true }).click();
  await expect(page.getByText("暂无已删除的日记")).toBeVisible();
  await page.goto("/#/today?day=2026-12-23");
  await expect(diary).toHaveValue("最后一次修改");
});
