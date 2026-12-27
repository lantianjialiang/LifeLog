import { test, expect } from "@playwright/test";

test("calendar shows the selected entry inline and searches entries", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const day = "2024-02-29";
  const text =
    "桥头遇见🌱。\n\n" + "https://example.com/" + "a".repeat(160) + "日落";
  await page.goto("/#/today?day=" + day);
  await page.getByLabel("日记原文").fill(text);
  await expect(page.getByText("日记已保存")).toBeVisible();
  await page.goto("/#/calendar?day=2024-02-01");
  const empty = page.getByRole("button", { name: "2024-02-01" });
  await empty.click();
  await expect(page.getByRole("button", { name: /AI 总结/ })).toBeDisabled();
  const selected = page.getByRole("button", { name: day });
  await selected.click();
  await expect(selected).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: "读全文" })).toHaveCount(0);
  await expect(page.locator(".calExcerpt")).toContainText("桥头遇见");
  await expect(page.locator(".excerptTools")).toContainText("字");
  await page.getByRole("link", { name: "继续编辑" }).click();
  await expect(page.getByLabel("日记原文")).toHaveValue(text);

  await page.goto("/#/calendar");
  const search = page.getByRole("searchbox");
  await search.fill("桥头");
  await page.locator(".searchResults .row").click();
  await expect(page.getByLabel("日记原文")).toHaveValue(text);
  await page.goBack();
  await expect(search).toHaveValue("桥头");
  await expect(page.locator(".searchResults mark")).toHaveText("桥头");
});
