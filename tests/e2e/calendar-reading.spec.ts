import { test, expect } from "@playwright/test";

test("calendar reads the full entry on its own page and returns to the selected date", async ({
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
  const selected = page.getByRole("button", { name: day });
  await selected.click();
  const read = page.getByRole("link", { name: "读全文" });
  await read.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/calendar\?day=2024-02-29&entry=full$/);
  const reader = page.locator(".calendarReading");
  await expect(reader.locator("h2")).toBeFocused();
  await expect(reader.locator(".prose")).toHaveJSProperty("textContent", text);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  expect(
    await reader.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.goBack();
  await expect(selected).toHaveAttribute("aria-pressed", "true");
  await expect(read).toBeFocused();

  await page.goto("/#/calendar?day=" + day + "&entry=full");
  await page.reload();
  await expect(reader.locator(".prose")).toHaveJSProperty("textContent", text);
  await expect(reader.locator("h2")).toBeFocused();
  await reader.getByRole("link", { name: /返回日历/ }).click();
  await expect(page).toHaveURL(/\/calendar\?day=2024-02-29$/);
  await expect(selected).toHaveAttribute("aria-pressed", "true");
  await expect(read).toBeFocused();

  const search = page.getByRole("searchbox");
  await search.fill("桥头");
  await page.locator(".searchResults .row").click();
  await expect(page.getByLabel("日记原文")).toHaveValue(text);
  await page.goBack();
  await expect(search).toHaveValue("桥头");
  await expect(page.locator(".searchResults mark")).toHaveText("桥头");
});
