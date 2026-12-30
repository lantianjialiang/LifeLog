import { vi } from "vitest";
import { createHash } from "node:crypto";

export type Remote = {
  files: Map<string, { text: string; sha: string }>;
  photos?: Map<string, { bytes: Buffer; sha: string }>;
  failPhotoIndex?: boolean;
};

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
        const photo = [...(remote.photos?.values() ?? [])].find(
          (item) => item.sha === sha,
        );
        if (
          photo &&
          new Headers(init?.headers).get("Accept") ===
            "application/vnd.github.raw+json"
        )
          return new Response(new Uint8Array(photo.bytes));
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
      if (name?.endsWith(".jpg")) {
        const photos = (remote.photos ??= new Map());
        const existing = photos.get(name);
        if (init?.method === "PUT") {
          if (existing) return new Response("duplicate", { status: 422 });
          const bytes = Buffer.from(
            JSON.parse(String(init.body)).content,
            "base64",
          );
          const sha = createHash("sha1")
            .update(`blob ${bytes.length}\0`)
            .update(bytes)
            .digest("hex");
          photos.set(name, { bytes, sha });
          return Response.json({ content: { sha } });
        }
        return existing
          ? Response.json({
              name: name.slice(name.lastIndexOf("/") + 1),
              sha: existing.sha,
              size: existing.bytes.length,
            })
          : new Response("missing", { status: 404 });
      }
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as {
          content: string;
          sha?: string;
        };
        if (name === "photos.json" && remote.failPhotoIndex)
          return new Response("retry", { status: 503 });
        const current = name ? remote.files.get(name) : undefined;
        if (body.sha && current && current.sha !== body.sha)
          return new Response("conflict", { status: 409 });
        if (!body.sha && current)
          return new Response("exists", { status: 422 });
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
