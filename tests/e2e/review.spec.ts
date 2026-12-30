import { test, expect } from "@playwright/test";
import { generateDailySummary, mockDailySummary } from "./mock-daily-summary";
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
test("mobile review hierarchy, persistence, trash and stale sources", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    calls.push(route.request().postDataJSON().messages[1].content);
    const content = "## 今日纪事\n整理正文\n## 标签\n散步、散步";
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
  await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
  for (const [tab, writeLabel, field, body] of [
    ["月", "写月记", "月记正文", "## 本月一句话\n月度记录"],
    [
      "年",
      "写年记",
      "年记正文",
      "## 时间线\n- 12月 开始散步\n## 我的变化\n年度记录",
    ],
    [
      "全部",
      "写总结",
      "总结正文",
      "## 人生阶段\n2026年 新阶段\n## 一直在意的事\n健康",
    ],
  ] as const) {
    await page.getByText(tab, { exact: true }).click();
    await page.getByRole("button", { name: writeLabel, exact: true }).click();
    await page.getByRole("textbox", { name: field }).fill(body);
    await page.getByRole("button", { name: "‹ 回顾" }).click();
  }
  await page.getByText("全部", { exact: true }).click();
  await expect(page.locator(".reviewExcerpt")).toContainText("新阶段");
  expect(calls).toHaveLength(1);
  await page.reload();
  await page.getByText("全部", { exact: true }).click();
  await page
    .locator(".rhythm")
    .getByRole("button", { name: "2026", exact: true })
    .click();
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
  await page.getByText("删除", { exact: true }).click();
  await expect(page.getByText(/已移至最近删除/)).toBeVisible();
  await page.goto("/#/settings?panel=trash");
  await page.getByText("恢复", { exact: true }).click();
  await expect(page.getByText("暂无已删除的日记")).toBeVisible();
  await page.goto("/#/review");
  await page.getByText("月", { exact: true }).click();
  await page.getByLabel("回顾月份").fill("2026-12");
  for (const tab of ["月", "年", "全部"]) {
    await page.getByText(tab, { exact: true }).click();
    await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "编辑总结" }).click();
  await expect(page.locator(".reviewDraftCount")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /重新生成|更新.*总结|生成.*总结/ }),
  ).toBeVisible();
  await page.getByLabel("更多", { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "复制", exact: true }),
  ).toBeVisible();
  expect(calls).toHaveLength(1);
});

test("calendar opens the selected summary and returns to the same date", async ({
  page,
}) => {
  const day = "2024-02-29";
  await mockDailySummary(page, "初版整理稿");
  await page.addInitScript(() =>
    localStorage.setItem("lifelog-style", "colorful"),
  );
  await page.goto("/#/today?day=" + day);
  await page.getByLabel("日记原文").fill("闰日");
  await expect(page.getByText("日记已保存")).toBeVisible();
  const summaryStyle = (el: HTMLElement) => {
    const style = getComputedStyle(el);
    const icon = getComputedStyle(el.querySelector(".actionIcon")!);
    return [
      style.backgroundColor,
      style.color,
      style.fontSize,
      style.fontWeight,
      icon.backgroundColor,
      icon.color,
    ];
  };
  const todayStyle = await page
    .getByRole("button", { name: "AI 总结", exact: true })
    .evaluate(summaryStyle);
  expect(todayStyle[0]).toBe("rgba(0, 0, 0, 0)");
  expect(todayStyle[4]).toBe("rgba(0, 0, 0, 0)");
  await page.goto("/#/calendar");
  await expect(page.locator("main.calendar")).toHaveCSS(
    "background-color",
    "rgb(245, 246, 250)",
  );
  await expect(page.locator(".dates")).toHaveCSS("width", "330px");
  await expect(page.locator(".calDetail .actions")).toHaveCSS("width", "330px");
  await page.getByLabel("月份").fill("2024-02");
  await page.getByLabel(day).click();
  const calendarSummary = page.getByRole("link", {
    name: "AI 总结",
    exact: true,
  });
  expect(await calendarSummary.evaluate(summaryStyle)).toEqual(todayStyle);
  await calendarSummary.click();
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

test("desktop weekly stat details keep to three lines and expand on demand", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 844 });
  for (const day of ["2024-02-26", "2024-02-27", "2024-02-28", "2024-02-29"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("闰日记录");
    await page.getByRole("button", { name: "保存日记" }).click();
    await expect(page.getByText("日记已保存")).toBeVisible();
  }
  await page.goto("/#/review?tab=week&week=2024-02-26");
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
  await expect(
    page.locator(".figurePanel").getByRole("link", { name: /2月29日/ }),
  ).toBeVisible();
});

test("full-width mobile reviews show rhythm and drill-down", async ({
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
  await expect(page.locator(".figures")).toHaveCount(0);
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

test("review chains daily drafts, weekly, monthly, annual and all-time summaries", async ({
  page,
}) => {
  const payloads: Record<string, unknown>[] = [];
  await page.route("https://api.example.com/**", async (route) => {
    const input = JSON.parse(
      route.request().postDataJSON().messages[1].content,
    ) as Record<string, unknown>;
    payloads.push(input);
    const source =
      "每日 AI 整理稿" in input
        ? "每日 AI 整理稿"
        : "周记" in input
          ? "周记"
          : "月总结" in input
            ? "月总结"
            : "年总结" in input
              ? "年总结"
              : "日记原文";
    const content =
      source === "日记原文"
        ? "每日整理 " + input.日期
        : source === "每日 AI 整理稿"
          ? "周记起稿"
          : source === "周记"
            ? "月记起稿"
            : source === "月总结"
              ? "年记起稿"
              : "全部总结起稿";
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
  for (const day of ["2026-12-21", "2026-12-22", "2026-12-23"]) {
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill("原文 " + day);
    await page.getByLabel("日记原文").blur();
    await page.getByRole("button", { name: "AI 总结", exact: true }).click();
    await generateDailySummary(page);
  }
  await page.goto("/#/review?tab=week&week=2026-12-21");
  await page.locator(".weekOverview summary").click();
  await expect(page.locator(".childSummaries")).toContainText(
    "每日整理 2026-12-22",
  );
  await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
  await page.getByRole("button", { name: "写周记", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "用 AI 起稿", exact: true }).click();
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(
    page.locator(".weekOverview").getByRole("button", { name: "编辑" }),
  ).toContainText("周记起稿");

  await page.goto("/#/review?tab=month&month=2026-12");
  await expect(page.locator(".childSummaries")).toContainText("周记");
  await expect(page.locator(".childSummaries")).toContainText("周记起稿");
  await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
  await page.getByRole("button", { name: "写月记", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "生成本月总结", exact: true }).click();
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.locator(".reviewExcerpt")).toHaveText("月记起稿");
  const monthly = payloads.find((p) => "周记" in p)!;
  expect(JSON.stringify(monthly["周记"])).toContain("周记起稿");
  expect(JSON.stringify(monthly["周记"])).not.toContain("原文 2026-12-22");

  await page.goto("/#/review?tab=year&month=2026-12");
  await expect(page.locator(".childSummaries")).toContainText("月记");
  await expect(page.locator(".childSummaries")).toContainText("月记起稿");
  await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
  await page.getByRole("button", { name: "写年记", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "生成年总结", exact: true }).click();
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.locator(".reviewExcerpt")).toHaveText("年记起稿");
  expect(
    JSON.stringify(payloads.find((p) => "月总结" in p)!["月总结"]),
  ).toContain("月记起稿");

  await page.goto("/#/review?tab=all&month=2026-12");
  await expect(
    page.getByRole("heading", { name: "年记", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".childSummaries")).toContainText("年记起稿");
  await expect(page.locator(".periodActions .topAction")).toHaveCount(0);
  await page.getByRole("button", { name: "写总结", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "生成总结", exact: true }).click();
  await page.getByRole("button", { name: "‹ 回顾" }).click();
  await expect(page.locator(".reviewExcerpt")).toHaveText("全部总结起稿");
  expect(
    JSON.stringify(payloads.find((p) => "年总结" in p)!["年总结"]),
  ).toContain("年记起稿");
});
