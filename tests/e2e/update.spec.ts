import { createServer } from "node:http";
import { once } from "node:events";
import { test, expect } from "@playwright/test";
import metadata from "../../package.json" with { type: "json" };

test("resume detects a new worker and reloads only after approval", async ({
  page,
  baseURL,
}) => {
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
    if (!address || typeof address === "string") throw Error();
    await page.goto("http://127.0.0.1:" + address.port + "/#/settings");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect(
      page.getByText("v" + metadata.version, { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "检查更新" }).click();
    await expect(page.getByText("已是最新版本")).toBeVisible();
    await page.goto(
      "http://127.0.0.1:" + address.port + "/#/settings?panel=model",
    );
    const modelName = page.getByLabel("模型名称");
    await modelName.fill("尚未保存的输入");
    release++;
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
    if (!rowBox || !laterBox || !updateBox)
      throw Error("Update actions missing");
    expect(laterBox.x).toBeCloseTo(rowBox.x);
    expect(updateBox.x + updateBox.width).toBeCloseTo(rowBox.x + rowBox.width);
    expect(updateBox.width).toBeGreaterThan(laterBox.width);
    await later.click();
    await expect(update).toBeHidden();
    await expect(modelName).toHaveValue("尚未保存的输入");
    await page.goto("http://127.0.0.1:" + address.port + "/#/settings");
    await page.getByRole("button", { name: "检查更新" }).click();
    await Promise.all([page.waitForEvent("load"), update.click()]);
    await expect(
      page.getByText("v" + metadata.version, { exact: false }),
    ).toBeVisible();
    await page.goto(
      "http://127.0.0.1:" + address.port + "/#/settings?panel=model",
    );
    await expect(modelName).toHaveValue("");
    await expect(update).toBeHidden();
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
