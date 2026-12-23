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
  await page.getByText(/新阶段/).click();
  await expect(page.getByRole("heading", { name: "时间线" })).toBeVisible();
  await page.getByRole("button", { name: /12月 开始散步/ }).click();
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
  await page.getByText("月", { exact: true }).click();
  await page.getByLabel("回顾月份").fill("2026-12");
  for (const tab of ["月", "年", "全部"]) {
    await page.getByText(tab, { exact: true }).click();
    await expect(page.getByRole("button", { name: /可更新/ })).toBeVisible();
  }
  await page.getByRole("button", { name: /可更新/ }).click();
  await expect(page.getByText(/没有可用的每日 AI 整理稿/)).toBeVisible();
  expect(calls).toHaveLength(4);
});

test("calendar opens the selected summary and returns to the same date", async ({
  page,
}) => {
  const day = "2024-02-29";
  await page.goto("/#/today?day=" + day);
  await page.getByLabel("日记原文").fill("闰日");
  await expect(page.getByText(/已自动保存/)).toBeVisible();
  const ai = await page.getByRole("button", { name: "AI 总结" }).boundingBox();
  const more = await page.getByLabel("更多").boundingBox();
  expect(more!.x - ai!.x - ai!.width).toBe(12);
  await page.goto("/#/calendar");
  await expect(page.locator("main.calendar")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator(".dates")).toHaveCSS("width", "358px");
  await expect(page.locator(".calDetail .actions")).toHaveCSS("width", "358px");
  await page.getByLabel("月份").fill("2024-02");
  await page.getByLabel(day).click();
  await page.getByRole("link", { name: "AI 总结", exact: true }).click();
  await expect(page.getByText(/尚未生成整理稿/)).toBeVisible();
  await page.getByLabel("更多").click();
  await expect(page.locator("details.more[open]")).toHaveCount(1);
  await page.locator("h2.dateTitle").click();
  await expect(page.locator("details.more[open]")).toHaveCount(0);
  await page.getByLabel("更多").click();
  await page.getByText("编辑整理稿").click();
  await page.getByLabel("AI 总结").fill("闰日整理稿");
  await page.getByRole("button", { name: "完成" }).click();
  await expect(page.locator(".reading")).toHaveText("闰日整理稿");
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
      "rgb(255, 255, 255)",
    );
    await expect(page.locator(".recap")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
  }
});

test("full-width mobile reviews show real counts, streaks and distribution", async ({
  page,
}) => {
  for (const day of ["2024-02-01", "2024-02-28", "2024-02-29"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("闰日记录");
    await expect(page.getByText(/已自动保存/)).toBeVisible();
  }
  await page.goto("/#/review");
  await expect(
    page.getByRole("button", { name: "周", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("本周还没写。")).toBeVisible();
  await page.getByText("月", { exact: true }).click();
  await page.getByLabel("回顾月份").fill("2024-02");
  await expect(page.locator(".stats section b")).toHaveText([
    "3",
    "12+ 0",
    "2",
  ]);
  await expect(page.locator(".bars a")).toHaveCount(29);
  await expect(page.locator(".bars .filled")).toHaveCount(3);
  await expect(page.locator(".stats")).toHaveCSS("width", "358px");
  await page.getByText("年", { exact: true }).click();
  const viewMonth = page.getByRole("button", { name: /查看月总结/ });
  const connect = page.getByRole("link", { name: "连接 AI 模型" });
  for (const control of [viewMonth, connect]) {
    const inset = await control.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return (
        range.getBoundingClientRect().left - el.getBoundingClientRect().left
      );
    });
    expect(inset).toBeCloseTo(12, 0);
    await expect(control).toHaveCSS("padding-left", "12px");
  }
  expect((await viewMonth.boundingBox())?.x).toEqual(
    (await connect.boundingBox())?.x,
  );
  await expect(page.locator(".monthGrid .marked")).toHaveText("2月");
  await page.getByText("全部", { exact: true }).click();
  await expect(page.getByText("2024 年至今")).toBeVisible();
  const prev = page.getByRole("button", { name: "上一周期" });
  const next = page.getByRole("button", { name: "下一周期" });
  await expect(prev).toBeDisabled();
  await expect(next).toBeDisabled();
  await expect(prev).toHaveCSS("background-color", "rgb(245, 246, 250)");
  await page.getByText("年", { exact: true }).click();
  await page.getByText("查看月总结", { exact: false }).click();
  await page.getByLabel("2024-02-29").click();
  await expect(page.getByLabel("日记原文")).toHaveValue("闰日记录");
  await page.goto("/#/settings");
  await expect(page.getByLabel("模型名称")).toHaveCSS("width", "322px");
});
