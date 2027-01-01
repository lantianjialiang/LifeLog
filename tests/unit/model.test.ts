import { it, expect, vi, afterEach } from "vitest";
import {
  request,
  endpoint,
  dailyPrompt,
  defaultPrompt,
  previousCompactPrompt,
  previousNarrativePrompt,
  previousBlogPrompt,
  previousStructuredPrompt,
} from "../../src/infra/ai/local";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("updates the saved stock daily prompt and keeps edited prompts", () => {
  expect(dailyPrompt()).toBe(defaultPrompt);
  expect(dailyPrompt(previousCompactPrompt)).toBe(defaultPrompt);
  expect(dailyPrompt(previousNarrativePrompt)).toBe(defaultPrompt);
  expect(dailyPrompt(previousBlogPrompt)).toBe(defaultPrompt);
  expect(dailyPrompt(previousStructuredPrompt)).toBe(defaultPrompt);
  expect(defaultPrompt).toContain("最多 650 字");
  expect(defaultPrompt).toContain("每件事单独成段，段与段之间空一行");
  for (const section of ["今日纪事", "今日感受", "今日思考", "值得记住的瞬间"])
    expect(defaultPrompt).toContain("## " + section);
  const custom = previousBlogPrompt + "\n记录当天读的书。";
  expect(dailyPrompt(custom)).toBe(custom);
});
it("blocks local servers, credentials and queries", () => {
  for (const url of [
    "https://localhost/v1",
    "https://127.0.0.1/v1",
    "https://[::1]/v1",
    "https://user@example.org/v1",
    "https://example.org/v1?q=x",
    "http://localhost.example/v1",
    "http://user@localhost/v1",
    "http://localhost/v1?q=x",
    "http://localhost/reset",
  ])
    expect(() => endpoint(url)).toThrow();
});
it("accepts only valid replies and sends no cookies", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: "合成总结" } }] }),
    )
    .mockResolvedValueOnce(Response.json({ choices: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", mock);
  const call = () =>
    request(
      {
        base: "https://example.org/v1",
        model: "test",
        prompt: "test",
        key: "",
      },
      new AbortController().signal,
      { day: "2024-02-29", entries: ["合成输入"] },
    );
  expect(await call()).toBe("合成总结");
  expect(mock).toHaveBeenCalledWith(
    "https://example.org/v1/chat/completions",
    expect.objectContaining({
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    }),
  );
  await expect(call()).rejects.toThrow();
  await expect(call()).rejects.toThrow("429");
});
it("requires HTTPS for external endpoints", () => {
  expect(endpoint("https://example.org/v1")).toBe(
    "https://example.org/v1/chat/completions",
  );
  expect(() => endpoint("http://example.org/v1")).toThrow();
});
