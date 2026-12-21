import { test, expect } from "@playwright/test";
test("production shell", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "LifeLog" })).toBeVisible();
});
