import { expect, test, type Page } from "@playwright/test";
import { generateDailySummary, mockDailySummary } from "./mock-daily-summary";

const day = "2024-12-23";
const original = "第一段原文\n\n第二段原文";
const previous =
  "## 20241223\n\n手动整理第一段\n\n手动整理第二段\n\n## 标签\n\n#手动整理";

async function stored(page: Page) {
  return page.evaluate(
    (day) =>
      new Promise<{
        page?: {
          entries: { text: string }[];
          summary: string;
          version: number;
        };
        draft?: { text: string };
      }>((resolve, reject) => {
        const request = indexedDB.open("LifeLogLocal");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction(["pages", "drafts"]);
          const entry = transaction.objectStore("pages").get(day);
          const draft = transaction.objectStore("drafts").get(day);
          transaction.oncomplete = () => {
            database.close();
            resolve({ page: entry.result, draft: draft.result });
          };
          transaction.onerror = () => {
            database.close();
            reject(transaction.error);
          };
        };
      }),
    day,
  );
}

test.use({ serviceWorkers: "block" });

test("mobile diary returns to the same date after model setup and generating", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const content = "## 20241223\n\n去散步了。\n\n## 标签\n\n散步、日记";
  const requests: { role: string; content: string }[][] = [];
  await page.route("https://api.example.com/**", async (route) => {
    requests.push(route.request().postDataJSON().messages);
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { choices: [{ message: { content } }] },
    });
  });
  await page.goto("/#/settings?panel=model");
  await expect(page.getByRole("link", { name: "返回我" })).toBeVisible();
  await page.getByRole("link", { name: "今日", exact: true }).click();
  await page.getByLabel("日记日期").fill(day);
  const entry = page.getByLabel("日记原文");
  await entry.fill(original);
  await expect(page.getByText("日记已保存")).toBeVisible();
  const openSummary = page.getByRole("button", {
    name: "AI 总结",
    exact: true,
  });
  await openSummary.click();
  const summaryUrl = page.url();
  await page.getByRole("link", { name: "连接 AI 模型" }).click();
  await page.getByLabel("模型名称").fill("synthetic");
  await page.getByLabel("API Base URL").fill("https://api.example.com/v1");
  await page.getByRole("button", { name: "保存配置", exact: true }).click();
  await expect(page.locator(".connection")).toContainText("已保存");
  await page.getByRole("button", { name: "返回日记" }).click();
  await expect(page).toHaveURL(summaryUrl);
  await generateDailySummary(page);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.[0]).toMatchObject({ role: "system" });
  expect(requests[0]?.[0]?.content).toContain("## 20241223");
  expect(requests[0]?.[0]?.content).toContain("最多 120 字");
  expect(requests[0]?.[0]?.content).toContain("## 标签");
  await expect(page.getByText("去散步了。", { exact: true })).toBeVisible();

  const diaryUrl = /#\/today\?day=2024-12-23$/;
  await page.getByRole("button", { name: /返回/ }).click();
  await expect(page).toHaveURL(diaryUrl);
  await expect(entry).toHaveValue(original);
  await openSummary.click();
  await expect(page.getByText("去散步了。", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(diaryUrl);
  await expect(entry).toHaveValue(original);
  await openSummary.click();
  await page.reload();
  await expect(page).toHaveURL(diaryUrl);
  await expect(entry).toHaveValue(original);
});

for (const style of ["plain", "colorful"] as const) {
  test(`${style} daily draft keeps its actions visible with long content`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      (value) => localStorage.setItem("lifelog-style", value),
      style,
    );
    await mockDailySummary(page, "## 散步\n\n**日记正文**\n\n## 标签\n\n#记录");
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill(original);
    await expect(page.getByText("日记已保存")).toBeVisible();
    await page.getByRole("button", { name: "AI 总结", exact: true }).click();

    const draft = page.getByRole("textbox", { name: "AI 总结" });
    const preview = page.getByRole("button", { name: "编辑总结内容" });
    await preview.click();
    await expect(draft).toBeFocused();
    await draft.blur();
    await generateDailySummary(page);
    await expect(
      preview.locator("h2").filter({ hasText: "散步" }),
    ).toBeVisible();
    await expect(preview.locator("strong")).toHaveText("日记正文");
    await expect(draft).toHaveCount(0);

    const regenerate = page.getByRole("button", {
      name: "重新生成",
      exact: true,
    });
    await expect(regenerate).toHaveCSS("padding-inline-start", "12px");
    await expect(regenerate).toHaveCSS("padding-inline-end", "12px");
    await preview.hover();
    const idleBackground = await regenerate.evaluate(
      (control) => getComputedStyle(control).backgroundColor,
    );
    await regenerate.hover();
    await expect(regenerate).not.toHaveCSS("background-color", idleBackground);
    const more = page.getByLabel("更多", { exact: true });
    const copy = page.getByRole("button", { name: "复制", exact: true });
    const long = Array.from(
      { length: 80 },
      (_, i) => "日记第 " + i + " 段",
    ).join("\n\n");
    await preview.click();
    await draft.fill(long);
    await expect
      .poll(async () => (await stored(page)).page?.summary)
      .toBe(long);
    await expect(draft).toBeFocused();

    const scroll = page.locator(".dailyDraftBody");
    async function expectVisibleActions(scroller: typeof scroll) {
      await expect(regenerate).toBeInViewport({ ratio: 1 });
      await expect(more).toBeInViewport({ ratio: 1 });
      expect(
        await scroller.evaluate((field) => {
          field.scrollTop = field.scrollHeight;
          return field.scrollTop;
        }),
      ).toBeGreaterThan(0);
      await expect(regenerate).toBeInViewport({ ratio: 1 });
      await expect(more).toBeInViewport({ ratio: 1 });
    }
    for (const height of [844, 530]) {
      await page.setViewportSize({ width: 390, height });
      await expectVisibleActions(draft);
    }
    await draft.blur();
    await expect(draft).toHaveCount(0);
    for (const height of [844, 530]) {
      await page.setViewportSize({ width: 390, height });
      await expectVisibleActions(scroll);
    }
    await page.getByRole("button", { name: /返回/ }).click();
    const originalField = page.getByRole("textbox", { name: "日记原文" });
    await expect(originalField).toHaveValue(original);
    await originalField.fill(original + "\n\n补充一句");
    await expect
      .poll(async () => (await stored(page)).page?.entries[0]?.text)
      .toBe(original + "\n\n补充一句");
    await page.getByRole("button", { name: "AI 总结", exact: true }).click();
    await preview.click();
    await expect(draft).toHaveValue(long);
    await more.click();
    await expect(copy).toBeInViewport({ ratio: 1 });
    await expect(copy.locator(".actionIcon[data-kind='copy']")).toBeVisible();
  });
}

for (const style of ["plain", "colorful"] as const) {
  test(`${style} daily draft sheet matches the journal layout`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      (value) => localStorage.setItem("lifelog-style", value),
      style,
    );
    await page.goto("/#/today?day=" + day);
    await page.getByLabel("日记原文").fill(original);
    await expect(page.getByText("日记已保存")).toBeVisible();
    await page.getByRole("button", { name: "AI 总结", exact: true }).click();

    const sheet = page.locator(".dailyDraft");
    await expect(sheet.locator(".aiHead")).toHaveCount(0);
    await expect(page.locator(".dailyDraftPage > .segments")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "原文", exact: true }),
    ).toHaveCount(0);
    const status = page.locator(".dailyDraftHeading .dailyDraftStatus");
    await expect(status).toContainText("字");
    await page.getByRole("button", { name: "编辑总结内容" }).click();
    const draft = page.getByRole("textbox", { name: "AI 总结" });
    await draft.fill("一二三");
    await expect(status).toContainText("3 字");
    await expect(sheet.locator(".dailyDraftActions")).toHaveCount(0);
    const connect = page.getByRole("link", { name: /连接 AI 模型/ });
    await expect(connect).toBeVisible();
    const more = page.getByLabel("更多", { exact: true });
    const header = page.locator(".dailyDraftPage > .between");
    await expect(header.locator(".topAction")).toHaveCount(1);
    const actionBox = (await connect.boundingBox())!;
    const moreBox = (await more.boundingBox())!;
    expect(Math.abs(actionBox.y - moreBox.y)).toBeLessThan(12);
    expect(actionBox.x).toBeLessThan(moreBox.x);
    await more.click();
    const copy = page.getByRole("button", { name: "复制", exact: true });
    await expect(copy).toBeVisible();
    await expect(copy.locator(".actionIcon[data-kind='copy']")).toBeVisible();
    const menuBox = (await page
      .locator("details.more[open] > div")
      .boundingBox())!;
    expect(menuBox.width).toBeGreaterThanOrEqual(90);
    expect(menuBox.width).toBeLessThan(105);
    expect(await copy.boundingBox()).toMatchObject({ height: 46 });

    const statusBox = (await status.boundingBox())!;
    const dateBox = (await page
      .locator(".dailyDraftHeading .dateTitle")
      .boundingBox())!;
    expect(Math.abs(statusBox.y - dateBox.y)).toBeLessThan(20);
    expect(
      await status.evaluate((node) => getComputedStyle(node).fontSize),
    ).toBe("12px");
    const editorBottom = await page
      .locator(".dailyDraftBody")
      .evaluate((node) => node.getBoundingClientRect().bottom);
    const mainBottom = await page
      .locator("main.today")
      .evaluate((node) => node.getBoundingClientRect().bottom);
    expect(Math.abs(editorBottom - mainBottom)).toBeLessThan(1);
  });
}

for (const width of [880, 881]) {
  test(`AI summary saves directly and confirms replacements at ${width}px`, async ({
    page,
  }) => {
    const mobile = width === 880;
    await page.setViewportSize({ width, height: 900 });
    let calls = 0;
    let releaseCancelled = () => {};
    let releaseConflict = () => {};
    const conflict = new Promise<void>((resolve) => {
      releaseConflict = resolve;
    });
    const cancelled = new Promise<void>((resolve) => {
      releaseCancelled = resolve;
    });
    await page.route("https://api.example.com/**", async (route) => {
      const sequence = ++calls;
      if (sequence === 2) await cancelled;
      if (sequence === 6) await conflict;
      if (sequence === 4) {
        await route.abort();
      } else if (sequence === 3) {
        await route.fulfill({
          status: 500,
          headers: { "access-control-allow-origin": "*" },
          body: "test failure",
        });
      } else {
        await route
          .fulfill({
            headers: { "access-control-allow-origin": "*" },
            json: {
              choices: [{ message: { content: "生成的新总结 " + sequence } }],
            },
          })
          .catch((error: unknown) => {
            if (sequence !== 2) throw error;
          });
      }
    });
    await page.goto("/#/settings?panel=model");
    await page.getByLabel("模型名称").fill("synthetic");
    await page.getByLabel("API Base URL").fill("https://api.example.com/v1");
    await page.getByText("保存配置", { exact: true }).click();
    await expect(page.locator(".connection")).toContainText("已保存");

    const today = "/#/today?day=" + day;
    await page.goto(today);
    const entry = page.getByLabel("日记原文");
    const summary = page.getByRole("textbox", { name: "AI 总结" });
    const open = page.getByRole("button", { name: "AI 总结", exact: true });
    const generate = page.getByRole("button", { name: /生成总结|重新生成/ });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });

    await expect(summary).toHaveCount(0);
    await entry.fill(original);
    if (!mobile) await button("保存日记").click();
    await expect(page.getByText("日记已保存")).toBeVisible();
    if (mobile) await open.click();
    await expect(generate).toBeVisible();
    await expect(summary).toHaveCount(0);
    const blankSummary = page.getByRole("button", { name: "编辑总结内容" });
    await expect(blankSummary).toHaveText("点击落笔");
    await blankSummary.press("Enter");
    await expect(summary).toBeFocused();
    expect(
      await summary.evaluate((el) => getComputedStyle(el).outlineStyle),
    ).toBe("none");
    await summary.press("Control+Enter");
    await expect(blankSummary).toBeVisible();
    expect(calls).toBe(0);
    await expect(button("粘贴已有总结")).toHaveCount(0);
    await generate.click();
    await expect(
      page.getByText("生成的新总结 1", { exact: true }),
    ).toBeVisible();
    const seeded = (await stored(page)).page!;
    expect(seeded.version).toBe(2);
    expect(seeded.entries[0]?.text).toBe(original);
    await expect(button("编辑总结")).toHaveCount(0);
    await page.getByText("生成的新总结 1", { exact: true }).click();
    await expect(summary).toBeFocused();
    await expect(summary).toHaveValue("生成的新总结 1");
    await expect(page.locator(".summaryCard .reading")).toHaveCount(0);
    await summary.fill(previous);
    await expect(button("保存总结")).toHaveCount(0);
    await summary.blur();
    await expect(summary).toHaveCount(0);
    await expect(page.getByText("AI 总结已保存")).toBeVisible();
    if (mobile)
      await expect(page.locator(".summaryCard .journalPreview")).toContainText(
        "手动整理",
      );
    else
      await expect(page.locator(".summaryCard .chips")).toHaveText("手动整理");
    const before = (await stored(page)).page!;
    expect(before.summary).toBe(previous);

    page.once("dialog", (dialog) => void dialog.dismiss());
    await generate.click();
    expect(calls).toBe(1);
    expect((await stored(page)).page).toEqual(before);

    const replace = async () => {
      page.once("dialog", (dialog) => void dialog.accept());
      await generate.click();
    };
    await replace();
    await expect.poll(() => calls).toBe(2);
    await button("取消生成").click();
    releaseCancelled();
    await expect(page.getByText("已取消", { exact: true })).toBeVisible();
    expect((await stored(page)).page).toEqual(before);

    await replace();
    await expect.poll(() => calls).toBe(3);
    await expect(page.getByText(/HTTP 500/)).toBeVisible();
    expect((await stored(page)).page).toEqual(before);

    await replace();
    await expect.poll(() => calls).toBe(4);
    await expect(page.getByText(/连接失败/)).toBeVisible();
    expect((await stored(page)).page).toEqual(before);

    await replace();
    await expect(
      page.getByText("生成的新总结 5", { exact: true }),
    ).toBeVisible();
    await expect(summary).toHaveCount(0);
    const after = (await stored(page)).page!;
    expect(after.version).toBe(before.version + 1);
    expect(after.entries).toEqual(before.entries);
    expect(after.summary).toBe("生成的新总结 5");

    await replace();
    await expect.poll(() => calls).toBe(6);
    const concurrent = await page.context().newPage();
    await concurrent.setViewportSize({ width: 881, height: 900 });
    await concurrent.goto(today);
    await concurrent.getByLabel("日记原文").fill("另一页修改了原文");
    await concurrent.getByRole("button", { name: "保存修改" }).click();
    await expect(concurrent.getByText("日记已保存")).toBeVisible();
    const latest = (await stored(page)).page!;
    releaseConflict();
    await expect(
      page.getByRole("alert").filter({ hasText: "总结保存失败" }),
    ).toBeVisible();
    expect((await stored(page)).page).toEqual(latest);
    expect(latest.summary).toBe(after.summary);
    expect(latest.entries[0]?.text).toBe("另一页修改了原文");
    await concurrent.close();

    await page.reload();
    if (mobile) await open.click();
    await expect(
      page.getByText("生成的新总结 5", { exact: true }),
    ).toBeVisible();
    expect(calls).toBe(6);
  });
}

test("drafts survive crossing the breakpoint without submitting the entry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 881, height: 900 });
  await page.goto("/#/today?day=" + day);
  const entry = page.getByLabel("日记原文");
  await entry.fill(original);
  await page.setViewportSize({ width: 880, height: 900 });
  await expect(page.locator(".mobileJournal")).toBeVisible();
  await expect(entry).toHaveValue(original);
  await expect(page.getByText("草稿已保存 · 尚未写入日记")).toBeVisible();
  expect((await stored(page)).page).toBeUndefined();
  await page.reload();
  await expect(entry).toHaveValue(original);
  await entry.fill(original + "续写");
  await page.setViewportSize({ width: 881, height: 900 });
  await expect(page.locator(".composer")).toBeVisible();
  await expect(entry).toHaveValue(original + "续写");
  expect((await stored(page)).page).toBeUndefined();
  await page.getByRole("button", { name: "保存日记" }).click();
  await expect(page.getByText("日记已保存")).toBeVisible();
  expect((await stored(page)).draft).toBeUndefined();
  expect((await stored(page)).page?.entries[0]?.text).toBe(original + "续写");

  await page.setViewportSize({ width: 880, height: 900 });
  await expect(page.locator(".mobileJournal")).toBeVisible();
  await entry.fill("手机的待保存输入");
  await page.setViewportSize({ width: 881, height: 900 });
  await expect(page.locator(".composer")).toBeVisible();
  await expect(entry).toHaveValue("手机的待保存输入");
  expect((await stored(page)).page?.entries[0]?.text).toBe(original + "续写");
  expect((await stored(page)).draft?.text).toBe("手机的待保存输入");
});
