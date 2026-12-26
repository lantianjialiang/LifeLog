import { expect, type Page } from "@playwright/test";

export async function mockDailySummary(page: Page, content: string) {
  await page.addInitScript(() =>
    localStorage.setItem(
      "lifelog-ai-settings",
      JSON.stringify({
        remote: true,
        base: "https://daily-summary.example.com/v1",
        model: "test",
      }),
    ),
  );
  await page.route("https://daily-summary.example.com/**", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { choices: [{ message: { content } }] },
    }),
  );
}

export async function generateDailySummary(page: Page) {
  await page.getByRole("button", { name: "生成总结", exact: true }).click();
  await expect(page.getByText("AI 总结已保存", { exact: true })).toBeVisible();
}
