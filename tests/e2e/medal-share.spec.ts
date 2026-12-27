import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

test("shares the preview PNG with the saved profile from an earned medal", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ff0033";
    context.fillRect(0, 0, 32, 32);
    localStorage.setItem(
      "lifelog-profile",
      JSON.stringify({ nickname: "小蓝", avatar: canvas.toDataURL() }),
    );
    Object.defineProperties(navigator, {
      canShare: { value: ({ files }: ShareData) => files?.length === 1 },
      share: {
        value: async ({ files }: ShareData) => {
          const file = files?.[0];
          if (file)
            sessionStorage.setItem(
              "shared-medal",
              JSON.stringify([file.name, file.type, file.size]),
            );
        },
      },
    });
  });

  await page.goto("/#/today?day=2026-12-23");
  await page.getByLabel("日记原文").fill("私人记录");
  await expect(page.locator(".statusBar")).toContainText("日记已保存");
  await page.goto("/#/settings?panel=medals&id=first");
  const share = page.getByRole("button", { name: "分享勋章" });
  expect(
    await share.evaluate((element) => getComputedStyle(element).whiteSpace),
  ).toBe("nowrap");
  expect((await share.boundingBox())!.height).toBeLessThan(60);
  await share.click();
  const dialog = page.getByRole("dialog", { name: "分享勋章" });
  const image = dialog.getByRole("img", { name: /小蓝 · 初见/ });
  await expect(image).toBeVisible();
  expect(
    await image.evaluate(async (element: HTMLImageElement) => {
      await element.decode();
      const canvas = document.createElement("canvas");
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(element, 0, 0);
      return Array.from(context.getImageData(360, 756, 1, 1).data);
    }),
  ).toEqual([255, 0, 51, 255]);

  await dialog.getByRole("button", { name: "分享图片" }).click();
  const shared = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("shared-medal") ?? "null"),
  );
  expect(shared).toEqual([
    "LifeLog-first.png",
    "image/png",
    expect.any(Number),
  ]);

  const download = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "下载图片" }).click();
  expect((await download).suggestedFilename()).toBe(shared[0]);
  await dialog.getByRole("button", { name: "关闭预览" }).click();
  await expect(dialog).toBeHidden();
  await expect(share).toBeFocused();
  await share.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(share).toBeFocused();

  await page.goto("/#/settings?panel=medals&id=run100");
  await expect(page.locator(".medalDetail")).toContainText("最长连续 1/100 天");
  await expect(page.getByRole("button", { name: "分享勋章" })).toHaveCount(0);
});
