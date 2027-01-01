import { test, expect, type Page } from "@playwright/test";
import { decodeBase64, encodeBase64 } from "../helpers/base64";

const remote = new Map<string, { text: string; sha: string }>();
let counter = 0;

/** 用假的 GitHub 响应拦截 api.github.com，不碰真实仓库。 */
test.use({ serviceWorkers: "block" });

async function mockGitHub(
  page: Page,
  branches = ["main", "b-desk-test"],
  emptyTreeReturns404 = false,
) {
  await page.route(/https:\/\/api\.github\.com\/.*/, async (route) => {
    const request = route.request();
    const url = request.url();
    if (url === "https://api.github.com/repos/owner/repo")
      return route.fulfill({
        json: {
          private: true,
          default_branch: "main",
          permissions: { push: true, pull: true },
        },
      });
    if (url.startsWith("https://api.github.com/repos/owner/repo/branches"))
      return route.fulfill({ json: branches.map((name) => ({ name })) });
    if (url.includes("/contents?ref=")) return route.fulfill({ json: [] });
    if (url.includes("/git/trees/") && emptyTreeReturns404 && !remote.size)
      return route.fulfill({ status: 404, json: { message: "Not Found" } });
    if (url.includes("/git/trees/"))
      return route.fulfill({
        json: {
          truncated: false,
          tree: [...remote].map(([name, file]) => ({
            path: "lifelog/" + name,
            type: "blob",
            sha: file.sha,
          })),
        },
      });
    const blob = /\/git\/blobs\/([^?]+)$/.exec(url);
    if (blob) {
      const sha = decodeURIComponent(blob[1]!);
      const item = [...remote.values()].find((file) => file.sha === sha);
      if (!item) return route.fulfill({ status: 404, body: "missing" });
      return route.fulfill({
        json: {
          content: encodeBase64(item.text),
          encoding: "base64",
          sha,
          size: item.text.length,
        },
      });
    }
    const match = /\/contents\/lifelog(?:\/([^?]+))?(?:\?.*)?$/.exec(url);
    if (!match) return route.fulfill({ status: 404, body: "not found" });
    const name = match[1] ? decodeURIComponent(match[1]) : undefined;
    if (request.method() === "PUT") {
      const body = JSON.parse(request.postData() ?? "{}") as {
        content: string;
        sha?: string;
      };
      const current = name ? remote.get(name) : undefined;
      if (body.sha && current && current.sha !== body.sha)
        return route.fulfill({ status: 409, body: "conflict" });
      const sha = "sha-" + ++counter;
      remote.set(name!, { text: decodeBase64(body.content), sha });
      return route.fulfill({ json: { content: { sha }, commit: { sha } } });
    }
    if (!name)
      return route.fulfill({
        json: [...remote.entries()].map(([file, item]) => ({
          name: file,
          sha: item.sha,
          size: item.text.length,
        })),
      });
    const file = remote.get(name);
    if (!file) return route.fulfill({ status: 404, body: "missing" });
    return route.fulfill({
      json: {
        name: name.slice(name.lastIndexOf("/") + 1),
        type: "file",
        encoding: "base64",
        content: encodeBase64(file.text),
        sha: file.sha,
        size: file.text.length,
      },
    });
  });
}

async function connect(page: Page) {
  await page.goto("/#/settings?panel=sync");
  await page.getByLabel("仓库所有者").fill("owner");
  await page.getByLabel("仓库名").fill("repo");
  await page.getByLabel("分支").fill("main");
  await page.getByLabel("访问令牌").fill("ghp_synthetic");
  await page.getByRole("button", { name: "保存并连接" }).click();
  await expect(page.getByText(/已连接私有仓库/)).toBeVisible();
}

test.beforeEach(() => {
  remote.clear();
  counter = 0;
});

test("uses generic placeholder examples instead of a real account", async ({
  page,
}) => {
  await page.goto("/#/settings?panel=sync");
  await expect(page.getByLabel("仓库所有者")).toHaveAttribute(
    "placeholder",
    "your-github-name",
  );
  await expect(page.getByLabel("仓库名")).toHaveAttribute(
    "placeholder",
    "your-repo-name",
  );
});

test("connects to a private repository and uploads saved entries", async ({
  page,
}) => {
  await mockGitHub(page);
  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("同步原文");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();

  await connect(page);
  await page.getByRole("button", { name: "立即同步" }).click();
  await expect(page.getByText(/已同步/).first()).toBeVisible();

  expect([...remote.keys()].sort()).toEqual([
    "2024/02/2024-02-29-AI整理稿.md",
    "2024/02/2024-02-29.md",
    "2024/02/_sync.json",
    "settings.json",
  ]);
  const body = JSON.parse(remote.get("2024/02/_sync.json")!.text);
  expect(body.format).toBe("lifelog-markdown-1");
  expect(body.days[0].day).toBe("2024-02-29");
  expect(remote.get("2024/02/2024-02-29.md")?.text).toBe("同步原文");
});

test("offers a choice when the cloud copy of a day differs", async ({
  page,
}) => {
  await mockGitHub(page);
  remote.set("2024-02.json", {
    text: JSON.stringify({
      format: "lifelog-sync-1",
      updated: new Date().toISOString(),
      days: [
        {
          day: "2024-02-29",
          entries: [{ at: "2024-02-29T09:00:00Z", text: "云端原文" }],
          summary: "",
          stale: false,
        },
      ],
    }),
    sha: "sha-remote",
  });

  await page.goto("/#/today?day=2024-02-29");
  await page.getByLabel("日记原文").fill("本机原文");
  await page.getByText("保存日记").click();
  await expect(page.getByText("日记已保存")).toBeVisible();

  await connect(page);
  await page.getByRole("button", { name: "立即同步" }).click();
  await expect(page.getByText(/冲突 1 天/).first()).toBeVisible();
  await page.getByLabel("2024-02-29 冲突处理").selectOption("both");
  await page.getByRole("button", { name: "应用并上传" }).click();
  await expect(page.getByText(/已同步/).first()).toBeVisible();

  await page.goto("/#/today?day=2024-02-29");
  await expect(page.getByLabel("日记原文")).toHaveValue(/本机原文/);
  await expect(page.getByLabel("日记原文")).toHaveValue(/云端原文/);

  expect(remote.get("2024/02/2024-02-29.md")?.text).toContain("云端原文");
});

test("syncs to an empty desktop branch even when GitHub returns a missing tree", async ({
  page,
}) => {
  await page.goto("/#/settings?panel=sync");
  const branch = page.getByLabel("分支");
  await expect(branch).toHaveValue("b-desk-test");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(branch).toHaveValue("b-desk-test");
  await expect(
    page.getByRole("heading", { name: "GitHub 同步" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await mockGitHub(page, ["main", "b-desk-test"], true);
  await page.getByLabel("仓库所有者").fill("owner");
  await page.getByLabel("仓库名").fill("repo");
  await page.getByLabel("访问令牌").fill("ghp_synthetic");
  await page.getByRole("button", { name: "保存并连接" }).click();
  await expect(page.getByText(/同步分支 b-desk-test/)).toBeVisible();
  const write = page.waitForRequest(
    (request) =>
      request.method() === "PUT" &&
      request.url().includes("/contents/lifelog/"),
  );
  await page.getByRole("button", { name: "立即同步" }).click();
  expect((await write).postDataJSON().branch).toBe("b-desk-test");
});

test("suggests main on iPhone and respects a saved branch", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
  });
  try {
    const page = await context.newPage();
    await page.goto("/#/settings?panel=sync");
    const branch = page.getByLabel("分支");
    await expect(branch).toHaveValue("main");
    await page.evaluate(() => {
      localStorage.setItem(
        "lifelog-github",
        JSON.stringify({ owner: "owner", repo: "repo", branch: "custom" }),
      );
    });
    await page.reload();
    await expect(branch).toHaveValue("custom");
  } finally {
    await context.close();
  }
});

test("explains a missing test branch and only syncs the saved branch", async ({
  page,
}) => {
  await mockGitHub(page, ["main"]);
  await page.goto("/#/settings?panel=sync");
  const branch = page.getByLabel("分支");
  await expect(branch).toHaveValue("b-desk-test");
  const sync = page.getByRole("button", { name: "立即同步" });
  await expect(sync).toBeDisabled();
  await page.getByLabel("仓库所有者").fill("owner");
  await page.getByLabel("仓库名").fill("repo");
  await page.getByLabel("访问令牌").fill("ghp_synthetic");
  const connect = page.getByRole("button", { name: "保存并连接" });
  await connect.click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("找不到分支 b-desk-test");
  await expect(alert).toContainText("可用分支：main");
  expect(remote.size).toBe(0);
  await branch.fill("main");
  await connect.click();
  await expect(sync).toBeEnabled();
  await branch.fill("another-branch");
  await expect(sync).toBeDisabled();
  await expect(page.getByText(/配置已更改，请先保存并连接/)).toBeVisible();
});

test("keeps lower Sync fields visible when the mobile keyboard opens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/#/settings");
  await page.getByRole("link", { name: /数据与备份/ }).click();
  const headings = page.locator(".settingsDetail h2");
  await expect(headings).toHaveText(["数据与备份", "本地备份", "GitHub 同步"]);
  const action = page.getByRole("button", { name: "保存并连接" });
  const tokenField = page.getByLabel("访问令牌");
  expect((await action.boundingBox())!.x).toBeCloseTo(
    (await tokenField.boundingBox())!.x,
    0,
  );
  await tokenField.evaluate((input) => input.focus({ preventScroll: true }));
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", {
      configurable: true,
      value: 350,
    });
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(async () => {
      const box = await tokenField.boundingBox();
      return box ? box.y >= 0 && box.y + box.height <= 350 : false;
    })
    .toBe(true);
  await expect(tokenField).toBeFocused();
  const branch = page.getByLabel("分支");
  await branch.evaluate((input) => input.focus({ preventScroll: true }));
  await expect
    .poll(async () => {
      const box = await branch.boundingBox();
      return !!box && box.y >= 0 && box.y + box.height <= 350;
    })
    .toBe(true);
});

test("refuses a repository that is not private", async ({ page }) => {
  await page.route(/https:\/\/api\.github\.com\/.*/, (route) =>
    route.fulfill({ json: { private: false, default_branch: "main" } }),
  );
  await page.goto("/#/settings?panel=sync");
  await page.getByLabel("仓库所有者").fill("owner");
  await page.getByLabel("仓库名").fill("repo");
  await page.getByLabel("访问令牌").fill("ghp_synthetic");
  await page.getByRole("button", { name: "保存并连接" }).click();
  await expect(page.getByText(/不是私有仓库/)).toBeVisible();
});
