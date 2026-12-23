import { test, expect } from "@playwright/test";
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
test("mobile review hierarchy, persistence, trash and stale sources", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    calls.push(route.request().postDataJSON().messages[1].content);
    const content = [
      "## 今日纪事\n整理正文\n## 标签\n散步、散步",
      "## 本月一句话\n月度记录",
      "## 年度关键词\n散步：年度记录",
      "## 人生阶段\n2026年 新阶段\n## 一直在意的事\n健康",
    ][calls.length - 1];
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { choices: [{ message: { content } }] },
    });
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "lifelog-ai-settings",
      JSON.stringify({
        base: "https://api.example.com/v1",
        remote: true,
        model: "test",
      }),
    ),
  );
  await page.goto("/#/today?day=2026-12-22");
  await page.getByLabel("日记原文").fill("私密原文");
  await page.getByText("AI 总结").click();
  await expect(page.locator(".reading")).toContainText("整理正文");
  await page.getByText("‹ 返回").click();
  await expect(page.getByLabel("日记原文")).toHaveValue("私密原文");
  await page.goto("/#/review");
  await page.getByText("全部", { exact: true }).click();
  page.once("dialog", (d) => {
    expect(d.message()).toContain("需先补生成");
    void d.accept();
  });
  await page.getByText("生成全部总结").click();
  await expect(page.getByText("健康")).toBeVisible();
  expect(calls[1]).toContain("私密原文");
  expect(calls[2]).toContain("月度记录");
  expect(calls[2]).not.toContain("私密原文");
  expect(calls[3]).toContain("年度记录");
  expect(calls[3]).not.toContain("月度记录");
  await page.reload();
  await page.getByText("全部", { exact: true }).click();
  await page.getByText(/新阶段/).click();
  await expect(page.getByText("年度关键词")).toBeVisible();
  await page.getByText("12月", { exact: true }).click();
  await expect(page.getByText("月度记录")).toBeVisible();
  await page.getByLabel("2026-12-22").click();
  await page.getByLabel("日记原文").fill("改过原文");
  await page.getByText("AI 总结").click();
  await expect(page.getByText(/整理稿可更新/)).toBeVisible();
  await page.getByLabel("更多").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByText("删除日记").click();
  await expect(page.getByText(/已移至最近删除/)).toBeVisible();
  await page.goto("/#/settings");
  await page.getByText("恢复", { exact: true }).click();
  await expect(page.getByText("暂无已删除的日记")).toBeVisible();
  await page.goto("/#/review");
  await page.getByLabel("回顾月份").fill("2026-12");
  for (const tab of ["月", "年", "全部"]) {
    await page.getByText(tab, { exact: true }).click();
    await expect(page.getByRole("button", { name: /可更新/ })).toBeVisible();
  }
  expect(calls).toHaveLength(4);
});

test("calendar opens the selected summary and returns to the same date", async ({
  page,
}) => {
  const day = "2024-02-29";
  await page.goto("/#/today?day=" + day);
  await page.getByLabel("日记原文").fill("闰日");
  await expect(page.getByText(/已自动保存/)).toBeVisible();
  await page.goto("/#/calendar");
  await page.getByLabel("月份").fill("2024-02");
  await page.getByLabel(day).click();
  await page.getByRole("link", { name: "AI 总结", exact: true }).click();
  await expect(page.getByText(/尚未生成整理稿/)).toBeVisible();
  await page.getByLabel("更多").click();
  await page.getByText("编辑整理稿").click();
  await page.getByLabel("AI 总结").fill("闰日整理稿");
  await page.getByText("保存整理稿").click();
  await expect(page.locator(".reading")).toHaveText("闰日整理稿");
  await page.getByText("‹ 返回").click();
  await expect(page.getByLabel(day)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "AI 总结", exact: true }).click();
  await expect(page.locator(".reading")).toHaveText("闰日整理稿");
  await page.getByText("‹ 返回").click();
  await page.getByRole("link", { name: "回顾", exact: true }).click();
  for (const tab of ["月", "年", "全部"]) {
    await page.getByText(tab, { exact: true }).click();
    await expect(page.locator("main.review")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(page.locator(".recap")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
  }
});

test("review uses the same mobile calendar controls, dots and selected date", async ({
  page,
}) => {
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("闰日记录");
  await expect(page.getByText(/已自动保存/)).toBeVisible();
  await page.goto("/#/calendar");
  await page.getByLabel("月份").fill("2024-02");
  const dates = page.locator(".dates");
  const picker = page.locator(".monthPick");
  await expect(dates.locator(".has")).toHaveText(/29/);
  const grid = await dates.screenshot();
  const controls = await picker.screenshot();
  await page.goto("/#/review");
  await page.getByLabel("回顾月份").fill("2024-02");
  await expect(dates.locator(".has")).toHaveText(/29/);
  expect((await dates.screenshot()).equals(grid)).toBe(true);
  expect((await picker.screenshot()).equals(controls)).toBe(true);
  await page.getByLabel("2024-02-29").click();
  await expect(page.getByLabel("日记原文")).toHaveValue("闰日记录");
});
