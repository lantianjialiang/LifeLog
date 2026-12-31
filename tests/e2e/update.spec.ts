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

test("a new worker takes over by itself and reloads the app", async ({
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

  // Mark the running page so we can tell that it reloaded into the new build.
  await page.evaluate(() => {
    (window as unknown as { __marker?: string }).__marker = "old";
  });
  preview.publish();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );

  await expect
    .poll(
      async () => {
        try {
          return await page.evaluate(
            () =>
              (window as unknown as { __marker?: string }).__marker ?? "new",
          );
        } catch {
          // 重载会销毁执行上下文，等新页面准备好再问一次。
          return "reloading";
        }
      },
      { timeout: 30000 },
    )
    .toBe("new");
  await expect(page.getByText("已更新到最新版本")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "确认更新并重载" }),
  ).toBeHidden();
});

test("the app stays usable while an update arrives", async ({
  page,
  preview,
}) => {
  await page.goto(preview.origin + "/#/settings?panel=model");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  const modelName = page.getByLabel("模型名称");
  await modelName.fill("尚未保存的输入");

  preview.publish();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );

  // The update never blocks the page: no approval button, no blank screen.
  await expect(
    page.getByRole("button", { name: "确认更新并重载" }),
  ).toBeHidden();
  await expect(modelName).toBeVisible();
});
