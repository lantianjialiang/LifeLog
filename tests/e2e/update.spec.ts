import { createServer } from "node:http";
import { once } from "node:events";
import { test as base, expect } from "@playwright/test";
import metadata from "../../package.json" with { type: "json" };

const test = base.extend<{
  preview: { origin: string; publish: () => void };
}>({
  preview: async ({ baseURL }, use) => {
    let release = 1;
    // Isolate the update from the other tests using the production preview.
    const server = createServer((req, res) => {
      const path = req.url ?? "/";
      void fetch(baseURL + path)
        .then(async (response) => {
          res.setHeader(
            "Content-Type",
            response.headers.get("content-type") ?? "application/octet-stream",
          );
          res.setHeader("Cache-Control", "no-store");
          const content = Buffer.from(await response.arrayBuffer());
          res.write(content);
          res.end(path === "/sw.js" ? "\n// release " + release : "");
        })
        .catch(() => res.destroy());
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (!address || typeof address === "string")
        throw Error("Update preview did not get a port");
      await use({
        origin: "http://127.0.0.1:" + address.port,
        publish: () => {
          release++;
        },
      });
    } finally {
      server.close();
      server.closeAllConnections();
    }
  },
});

test("resume detects a new worker and reloads only after approval", async ({
  page,
  preview,
}) => {
  await page.goto(preview.origin + "/#/settings");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(
    page.getByText("v" + metadata.version, { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "检查更新" }).click();
  await expect(page.getByText("已是最新版本")).toBeVisible();
  await page.goto(preview.origin + "/#/settings?panel=model");
  const modelName = page.getByLabel("模型名称");
  await modelName.fill("尚未保存的输入");
  preview.publish();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  const update = page.getByRole("button", { name: "确认更新并重载" });
  await expect(update).toBeVisible({ timeout: 15000 });
  await expect(modelName).toBeFocused();
  const later = page.getByRole("button", { name: "稍后", exact: true });
  const actions = page.locator(".updateNoticeActions");
  const [rowBox, laterBox, updateBox] = await Promise.all([
    actions.boundingBox(),
    later.boundingBox(),
    update.boundingBox(),
  ]);
  if (!rowBox || !laterBox || !updateBox) throw Error("Update actions missing");
  expect(laterBox.x).toBeCloseTo(rowBox.x);
  expect(updateBox.x + updateBox.width).toBeCloseTo(rowBox.x + rowBox.width);
  expect(updateBox.width).toBeGreaterThan(laterBox.width);
  await later.click();
  await expect(update).toBeHidden();
  await expect(modelName).toHaveValue("尚未保存的输入");
  await page.goto(preview.origin + "/#/settings");
  await page.getByRole("button", { name: "检查更新" }).click();
  await Promise.all([page.waitForEvent("load"), update.click()]);
  await expect(
    page.getByText("v" + metadata.version, { exact: false }),
  ).toBeVisible();
  await page.goto(preview.origin + "/#/settings?panel=model");
  await expect(modelName).toHaveValue("");
  await expect(update).toBeHidden();
});

test("a waiting worker prompts only when updates are enabled or checked manually", async ({
  page,
  preview,
}) => {
  await page.goto(preview.origin + "/#/settings");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();

  const auto = page.getByRole("group", { name: "自动检查更新" });
  const on = auto.getByRole("button", { name: "开启", exact: true });
  const off = auto.getByRole("button", { name: "关闭", exact: true });
  const check = page.getByRole("button", { name: "检查更新" });
  const update = page.getByRole("button", { name: "确认更新并重载" });
  await off.click();
  await check.click();
  await expect(page.getByText("已是最新版本")).toBeVisible();

  preview.publish();
  // Install the new worker outside the app's manual and automatic checks.
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        return registration.waiting?.state;
      }),
    )
    .toBe("installed");
  await expect(update).toBeHidden();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(update).toBeHidden();

  await page.reload();
  await expect(off).toHaveAttribute("aria-pressed", "true");
  await expect(check).toBeEnabled();
  await expect(update).toBeHidden();

  await check.click();
  await expect(update).toBeVisible();
  await off.click();
  await expect(update).toBeHidden();
  await on.click();
  await expect(update).toBeVisible();
  await off.click();
  await expect(update).toBeHidden();
});
