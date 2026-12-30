import { vi } from "vitest";

export type Remote = { files: Map<string, { text: string; sha: string }> };

let counter = 0;

export function encode(text: string) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decode(text: string) {
  const binary = atob(text);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

export function resetRemote() {
  counter = 0;
}

/** 用假的 GitHub 响应拦截 api.github.com，不碰真实仓库。 */
export function installGitHub(remote: Remote, isPrivate = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.github.com/repos/owner/repo")
        return Response.json({
          private: isPrivate,
          default_branch: "main",
          permissions: { push: true, pull: true },
        });
      if (url.startsWith("https://api.github.com/repos/owner/repo/branches"))
        return Response.json([{ name: "main" }]);
      const blob = /\/git\/blobs\/([^?]+)$/.exec(url);
      if (blob) {
        const sha = decodeURIComponent(blob[1]!);
        const file = [...remote.files.values()].find(
          (item) => item.sha === sha,
        );
        if (!file) return new Response("missing", { status: 404 });
        return Response.json({
          content: encode(file.text),
          encoding: "base64",
          sha,
          size: file.text.length,
        });
      }
      const match = /\/contents\/lifelog(?:\/([^?]+))?(?:\?.*)?$/.exec(url);
      if (!match) return new Response("not found", { status: 404 });
      const name = match[1] ? decodeURIComponent(match[1]) : undefined;
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as {
          content: string;
          sha?: string;
        };
        const current = name ? remote.files.get(name) : undefined;
        if (body.sha && current && current.sha !== body.sha)
          return new Response("conflict", { status: 409 });
        const sha = "sha-" + ++counter;
        remote.files.set(name!, { text: decode(body.content), sha });
        return Response.json({ content: { sha }, commit: { sha } });
      }
      if (!name) {
        return Response.json(
          [...remote.files.entries()].map(([file, item]) => ({
            name: file,
            sha: item.sha,
            size: item.text.length,
          })),
        );
      }
      const file = remote.files.get(name);
      if (!file) return new Response("missing", { status: 404 });
      return Response.json({
        type: "file",
        encoding: "base64",
        content: encode(file.text),
        sha: file.sha,
        size: file.text.length,
      });
    }),
  );
}
