import { test, expect } from "@playwright/test";
test("draft, edit, history, offline and search", async ({ page, context }) => {
  await page.goto("/");
  const input = page.getByLabel("日记原文");
  await input.fill("合成记录🌱");
  await expect(page.getByText("草稿已保存")).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(input).toHaveValue("合成记录🌱");
  await page.getByText("保存日记").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await expect(input).toHaveValue("合成记录🌱");
  await input.fill("取消这次编辑");
  await page.getByText("取消修改").click();
  await expect(input).toHaveValue("合成记录🌱");
  await input.fill("第二版");
  await page.getByText("保存修改").click();
  await page.getByText(/历史版本/).click();
  page.on("dialog", (d) => void d.accept());
  await page.getByText("恢复此版本").click();
  await expect(input).toHaveValue("合成记录🌱");
  await page.getByText("日历", { exact: true }).last().click();
  await page.getByRole("searchbox").fill("🌱");
  await expect(page.locator(".row")).toHaveCount(1);
});
test("switch weeks and show tags from real saved summaries", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("下一周").click();
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-03-07");
  await page.getByLabel("上一周").click();
  await expect(page.getByLabel("日记日期")).toHaveValue("2024-02-29");
  await page.getByLabel("日记原文").fill("测试文字");
  await page.getByText("保存日记").click();
  await page.getByLabel("AI 总结").fill("## 标签\n阅读、散步");
  await page.getByText("保存总结").click();
  await expect(page.getByText(/AI 总结已保存/)).toBeVisible();
  await page.getByRole("link", { name: "回顾" }).click();
  await page.getByLabel("回顾月份").fill("2024-02");
  await expect(page.locator(".stats h2")).toContainText("1 天有记录");
  await expect(page.getByText("#阅读")).toBeVisible();
  await expect(page.locator(".wordStats b span")).toHaveText(["4", "+ 11"]);
  await page.getByLabel("回顾月份").fill("2024-03");
  await expect(page.locator(".wordStats b span")).toHaveText(["0", "+ 0"]);
});
test("calendar continue editing loads saved text", async ({ page }) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("日历回带内容");
  await page.getByText("保存日记").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await page.getByRole("link", { name: "日历", exact: true }).click();
  await page.getByLabel("月份").fill("2024-02");
  await page.getByRole("button", { name: "2024-02-29" }).click();
  await page.getByRole("link", { name: "继续编辑" }).click();
  const editor = page.getByLabel("日记原文");
  await expect(editor).toHaveValue("日历回带内容");
  await expect(editor).toBeFocused();
});
test("short home content stays at top and only three earlier versions remain", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/");
  const input = page.getByLabel("日记原文");
  await expect(input).toBeVisible();
  expect(
    await page
      .locator(".journal")
      .evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          el.closest("main")!.getBoundingClientRect().top,
      ),
  ).toBeLessThan(24);
  for (let i = 1; i <= 5; i++) {
    await input.fill("版本" + i);
    await expect(page.getByText(/已自动保存/)).toBeVisible();
    await expect(input).toHaveValue("版本" + i);
  }
  await page.getByText("AI 总结").click();
  await page.getByLabel("更多").click();
  await page.getByText("历史版本", { exact: true }).click();
  await page.getByText(/历史版本 · 3/).click();
  const picker = page.getByLabel("选择历史版本");
  await expect(picker.locator("option")).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await picker.selectOption(String(i));
    await expect(page.locator(".records article .prose")).toHaveText(
      "版本" + (4 - i),
    );
  }
  await page.reload();
  await expect(input).toHaveValue("版本5");
});

test("long counts remain readable on narrow screens", async ({ page }) => {
  await page.goto("/#/review");
  const counts = page.locator(".wordStats b");
  await expect(counts).toBeVisible();
  await counts.evaluate((el) => {
    el.style.fontSize = "14px";
    el.children[0]!.textContent = "12345678";
    el.children[1]!.textContent = "+ 87654321";
  });
  for (const width of [320, 375, 402, 900, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await counts.evaluate((el) => el.scrollWidth - el.clientWidth),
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
  const input = page.getByLabel("日记原文");
  for (const day of ["2024-02-01", "2024-03-01"]) {
    await page.goto("/#/today?day=" + day);
    await input.fill(
      day === "2024-02-01"
        ? "开头".repeat(100) + "前面 🌱A+B 后面"
        : "其他内容",
    );
    await page.getByText("保存日记").click();
    await expect(page.getByText("本地已保存")).toBeVisible();
  }
  await page
    .getByLabel("AI 总结")
    .fill("摘要".repeat(90) + "总结里有🌱a+b，🌱A+B");
  await page.getByText("保存总结").click();
  await expect(page.getByText(/AI 总结已保存/)).toBeVisible();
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
  await page.goto("/#/today?day=2024-05-01");
  const input = page.getByLabel("日记原文");
  await input.fill("琥珀原文");
  await page.getByText("保存日记").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await page.getByLabel("AI 总结").fill("琥珀总结");
  await page.getByText("保存总结").click();
  await expect(page.getByText(/AI 总结已保存/)).toBeVisible();
  await input.fill("琥珀草稿");
  await expect(page.getByText("草稿已保存")).toBeVisible();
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
test("saving a summary does not create a history version", async ({ page }) => {
  await page.goto("/#/today?day=2024-06-01");
  const input = page.getByLabel("日记原文");
  await input.fill("第一版原文");
  await page.getByText("保存日记").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await page.getByLabel("AI 总结").fill("第一版总结");
  await page.getByText("保存总结").click();
  await expect(page.getByText(/AI 总结已保存/)).toBeVisible();
  await expect(page.getByText(/历史版本/)).toHaveCount(0);
  await input.fill("第二版原文");
  await page.getByText("保存修改").click();
  await expect(page.getByText("本地已保存")).toBeVisible();
  await page.getByText(/历史版本 · 1/).click();
  await expect(page.getByLabel("选择历史版本").locator("option")).toHaveText(
    /第 1 版/,
  );
});
