// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "../../src/app/ErrorBoundary";
import { Recover } from "../../src/app/Recover";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("Recover", () => {
  test("offers a reload, a cache reset and a connection test", () => {
    const html = renderToStaticMarkup(
      <Recover title="应用出错了" detail="炸了" />,
    );
    expect(html).toContain("应用出错了");
    expect(html).toContain("炸了");
    expect(html).toContain("重新加载");
    expect(html).toContain("清除缓存并重载");
    expect(html).toContain("测试网络连接");
    expect(html).toContain("复制诊断信息");
    expect(html).toContain("清除缓存不会删除日记内容");
    expect(html).toContain('href="./recovery.html">紧急导出日记</a>');
  });
});

describe("ErrorBoundary", () => {
  test("shows the recovery page when a child fails to render", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    function Boom(): never {
      throw new Error("渲染炸了");
    }
    await act(async () => {
      root.render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>,
      );
    });
    expect(container.textContent).toContain("应用出错了");
    expect(container.textContent).toContain("渲染炸了");
    expect(container.querySelector("button")?.textContent).toBe("重新加载");
    await act(async () => root.unmount());
    vi.restoreAllMocks();
  });

  test("renders the children when nothing fails", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <ErrorBoundary>
          <p>日记还在</p>
        </ErrorBoundary>,
      );
    });
    expect(container.textContent).toBe("日记还在");
    await act(async () => root.unmount());
  });
});
