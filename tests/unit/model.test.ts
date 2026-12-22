import { it, expect, vi, afterEach } from "vitest";
import { summarize, endpoint } from "../../src/infra/ai/local";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("blocks remote servers, credentials and arbitrary paths", () => {
  for (const url of [
    "https://example.org/v1",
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
    summarize(
      "http://localhost:11434/v1",
      "test",
      ["合成输入"],
      new AbortController().signal,
    );
  expect(await call()).toBe("合成总结");
  expect(mock).toHaveBeenCalledWith(
    "http://localhost:11434/v1/chat/completions",
    expect.objectContaining({
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    }),
  );
  await expect(call()).rejects.toThrow();
  await expect(call()).rejects.toThrow("429");
});
