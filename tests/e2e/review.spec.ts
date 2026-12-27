import { test, expect } from "@playwright/test";
import { generateDailySummary, mockDailySummary } from "./mock-daily-summary";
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
      "## 时间线\n- 12月 开始散步\n## 我的变化\n年度记录",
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
  await page.getByLabel("日记原文").blur();
  await page.getByRole("button", { name: /AI 总结/ }).click();
  await generateDailySummary(page);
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
  await expect(page.locator(".reviewExcerpt")).toBeVisible();
  expect(calls[1]).toContain("整理正文");
  expect(calls[1]).not.toContain("私密原文");
  expect(calls[2]).not.toContain("整理正文");
  expect(calls[2]).toContain("月度记录");
  expect(calls[2]).not.toContain("私密原文");
  expect(calls[3]).toContain("年度记录");
  expect(calls[3]).not.toContain("月度记录");
  expect(calls[3]).not.toContain("整理正文");
  expect(calls[3]).not.toContain("私密原文");
  expect(calls.slice(1).map((call) => Object.keys(JSON.parse(call)))).toEqual([
    ["日期", "每日 AI 整理稿"],
    ["日期", "月总结"],
    ["日期", "年总结"],
  ]);
  await page.reload();
  await page.getByText("全部", { exact: true }).click();
  await page.getByRole("button", { name: /新阶段/ }).click();
  await expect(page.getByRole("heading", { name: "时间线" })).toBeVisible();
  await page.getByRole("button", { name: /12月 开始散步/ }).click();
  await expect(page.getByText("月度记录")).toBeVisible();
  await page.getByRole("link", { name: "2026-12-22", exact: true }).click();
  await expect(page.getByLabel("日记原文")).toHaveValue("私密原文");
  await page.getByLabel("日记原文").fill("改过原文");
  await page.getByLabel("日记原文").blur();
  await page.getByRole("button", { name: /AI 总结/ }).click();
  await expect(page.getByText("原文已修改")).toBeVisible();
  await page.getByLabel("更多").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByText("删除日记").click();
  await expect(page.getByText(/已移至最近删除/)).toBeVisible();
  await page.goto("/#/settings?panel=trash");
  await page.getByText("恢复", { exact: true }).click();
  await expect(page.getByText("暂无已删除的日记")).toBeVisible();
  await page.goto("/#/review");
  await page.getByText("月", { exact: true }).click();
  await page.getByLabel("回顾月份").fill("2026-12");
  for (const tab of ["月", "年", "全部"]) {
    await page.getByText(tab, { exact: true }).click();
    await expect(page.locator(".reviewCard small")).toContainText("可更新");
  }
  await page.getByRole("button", { name: "编辑全部总结" }).click();
  await page.getByRole("button", { name: /可更新/ }).click();
  await expect(page.getByText(/没有可用的每日 AI 整理稿/)).toBeVisible();
  expect(calls).toHaveLength(4);
});

test("calendar opens the selected summary and returns to the same date", async ({
  page,
}) => {
  const day = "2024-02-29";
  await mockDailySummary(page, "初版整理稿");
  await page.goto("/#/today?day=" + day);
  await page.getByLabel("日记原文").fill("闰日");
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/calendar");
  await expect(page.locator("main.calendar")).toHaveCSS(
    "background-color",
    "rgb(245, 246, 250)",
  );
  await expect(page.locator(".dates")).toHaveCSS("width", "330px");
  await expect(page.locator(".calDetail .actions")).toHaveCSS("width", "330px");
  await page.getByLabel("月份").fill("2024-02");
  await page.getByLabel(day).click();
  await page.getByRole("link", { name: "AI 总结", exact: true }).click();
  await expect(page.locator(".summaryCard .reading")).toHaveCount(0);
  await page.getByLabel("更多").click();
  await expect(page.locator("details.more[open]")).toHaveCount(1);
  await page.locator("h2.dateTitle").click();
  await expect(page.locator("details.more[open]")).toHaveCount(0);
  await generateDailySummary(page);
  await page.locator(".summaryCard .reading").click();
  await page.getByLabel("AI 总结").fill("闰日整理稿");
  await page.getByText("‹ 返回").click();
  await expect(page.getByLabel(day)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "AI 总结", exact: true }).click();
  await expect(page.locator(".reading")).toHaveText("闰日整理稿");
  await page.getByText("‹ 返回").click();
  await page.getByRole("link", { name: "回顾", exact: true }).click();
  for (const tab of ["周", "月", "年", "全部"]) {
    await page.getByText(tab, { exact: true }).click();
    await expect(page.locator("main.review")).toHaveCSS(
      "background-color",
      "rgb(245, 246, 250)",
    );
    await expect(page.locator(".recap")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
  }
});

test("stat details keep to three lines and expand on demand", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const day of ["2024-02-01", "2024-02-02", "2024-02-28", "2024-02-29"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("闰日记录");
    await expect(page.getByText("日记已保存")).toBeVisible();
  }
  await page.goto("/#/review?tab=month&month=2024-02");
  await page.locator('.figure[data-key="days"]').click();
  const rows = page.locator(".figurePanel .lineRow");
  await expect(rows).toHaveCount(3);
  const more = page.getByRole("button", { name: /还有 \d+ 项/ });
  await expect(more).toBeVisible();
  await more.click();
  await expect(rows).toHaveCount(5);
  await expect(page.locator(".figurePanel .figureList")).toBeVisible();
  // 明细只列已写日期，不再提示补写
  await expect(page.locator(".figurePanel")).not.toContainText("补写");
  await expect(page.getByRole("link", { name: /2月29日/ })).toBeVisible();
});

test("full-width mobile reviews show rhythm, figures and drill-down", async ({
  page,
}) => {
  for (const day of ["2024-02-01", "2024-02-28", "2024-02-29"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("闰日记录");
    await expect(page.getByText("日记已保存")).toBeVisible();
  }
  await page.goto("/#/review");
  await expect(
    page.getByRole("button", { name: "周", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("本周还没写。")).toBeVisible();
  await page.getByText("月", { exact: true }).click();
  await page.getByLabel("回顾月份").fill("2024-02");
  await expect(page.locator(".figure b")).toHaveText([
    "3 天",
    "原文 12 字",
    "2 天",
  ]);
  await expect(page.locator(".rhythmCell")).toHaveCount(29);
  await expect(page.locator(".rhythmCell:not(.l0)")).toHaveCount(3);
  await page.getByText("全部", { exact: true }).click();
  await expect(page.getByText("2024 年至今")).toBeVisible();
  const prev = page.getByRole("button", { name: "上一周期" });
  const next = page.getByRole("button", { name: "下一周期" });
  await expect(prev).toBeDisabled();
  await expect(next).toBeDisabled();
  await page.getByText("年", { exact: true }).click();
  await expect(page.locator(".rhythmCell")).toHaveCount(12);
  await page.getByLabel("2024年2月").click();
  await expect(page.locator(".rhythmCell")).toHaveCount(29);
  await expect(page.getByRole("link", { name: "2024-02-02" })).toHaveAttribute(
    "href",
    "#/today?day=2024-02-02",
  );
  await page.getByRole("link", { name: "2024-02-29", exact: true }).click();
  await expect(page.getByLabel("日记原文")).toHaveValue("闰日记录");
  await page.goto("/#/settings?panel=model");
  await expect(page.getByLabel("模型名称")).toHaveCSS("width", "322px");
});
