import { test, expect } from "@playwright/test";
test("offline reboot and static cache only", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.evaluate(async () => {
    for (const path of ["api/check", "photo.jpg", "export.zip"])
      await fetch(path);
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByLabel("日记原文")).toBeVisible();
  await page.getByLabel("日记原文").fill("离线测试");
  await expect(page.getByText("保存日记")).toBeVisible();
  await expect(page.getByText(/当前离线/)).toBeVisible();
  const urls = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const key of await caches.keys())
      for (const req of await (await caches.open(key)).keys())
        paths.push(new URL(req.url).pathname);
    return paths;
  });
  expect(urls).toContain("/index.html");
  expect(urls).toContain("/recovery.html");
  expect(urls).toContain("/recovery.js");
  for (const url of urls)
    expect(url).toMatch(
      /^\/(index\.html|recovery\.(?:html|js)|(?:apple-touch-icon|icon-(?:192|512|maskable-512))\.png|assets\/[\w.-]+\.(css|js)|manifest\.webmanifest)$/,
    );
  await page.goto("/recovery.html");
  await expect(
    page.getByRole("button", { name: "准备紧急备份" }),
  ).toBeEnabled();
});
