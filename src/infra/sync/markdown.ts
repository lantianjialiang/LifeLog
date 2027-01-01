import { z } from "zod";
import * as github from "../github/client";
import { content, type Content } from "../db/local";
import { parse, serialize, type Shard } from "./shards";

const format = "lifelog-markdown-1";
const divider = "\n\n---\n\n";
const noOriginal = "<!-- 暂无日记原文 -->\n";
const noSummary = "<!-- 暂无 AI 整理稿 -->\n";
const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const archivePath =
  /^(\d{4})\/(0[1-9]|1[0-2])\/(?:_sync\.json|\d{4}-\d{2}-\d{2}(?:-AI整理稿)?\.md)$/;
const indexSchema = z.strictObject({
  format: z.literal(format),
  shard: z.unknown(),
  days: z.array(
    z.strictObject({
      day: z.iso.date(),
      entries: z.array(
        z.object({ at: z.iso.datetime(), length: z.int().positive() }),
      ),
      stale: z.boolean(),
      original: z.string().min(1),
      summary: z.string().min(1),
      hasSummary: z.boolean(),
    }),
  ),
});

export function monthOf(path: string) {
  const match = archivePath.exec(path);
  return match ? match[1] + "-" + match[2] : undefined;
}

export function monthIndex(month: string) {
  return monthPattern.test(month)
    ? month.replace("-", "/") + "/_sync.json"
    : undefined;
}

function documents(day: string) {
  const prefix = day.slice(0, 7).replace("-", "/") + "/" + day;
  return [prefix + ".md", prefix + "-AI整理稿.md"] as const;
}

async function blobSha(text: string) {
  const encoder = new TextEncoder();
  const length = encoder.encode(text).byteLength;
  const bytes = encoder.encode("blob " + length + "\0" + text);
  const hash = await crypto.subtle.digest("SHA-1", bytes);
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Publish the small index last. Its blob references remain readable if a write is interrupted. */
export async function publishMonth(
  shard: Shard,
  remote: Readonly<Record<string, string>>,
  write: (name: string, text: string, sha?: string) => Promise<string>,
) {
  const days: z.infer<typeof indexSchema>["days"] = [];
  async function publish(name: string, text: string) {
    const sha = remote[name];
    if (sha && sha === (await blobSha(text))) return sha;
    return write(name, text, sha);
  }
  for (const day of shard.days) {
    const [originalPath, summaryPath] = documents(day.day);
    const original = await publish(
      originalPath,
      day.entries.length
        ? day.entries.map(({ text }) => text).join(divider)
        : noOriginal,
    );
    const summary = await publish(summaryPath, day.summary || noSummary);
    days.push({
      day: day.day,
      stale: day.stale,
      entries: day.entries.map(({ at, text }) => ({ at, length: text.length })),
      original,
      summary,
      hasSummary: !!day.summary,
    });
  }
  return JSON.stringify({
    format,
    shard: JSON.parse(serialize({ ...shard, days: [] })),
    days,
  });
}

export async function readMonth(
  month: string,
  raw: string,
  repo: github.Repo,
  token: string,
): Promise<Shard> {
  const manifest = indexSchema.parse(JSON.parse(raw));
  const shard = parse(month, JSON.stringify(manifest.shard));
  const days: Content[] = [];
  const seen = new Set<string>();
  const blobs = new Map<string, Promise<string>>();
  function read(sha: string) {
    const pending = blobs.get(sha) ?? github.readBlob(repo, token, sha);
    blobs.set(sha, pending);
    return pending;
  }
  for (const day of manifest.days) {
    if (!day.day.startsWith(month + "-") || seen.has(day.day))
      throw Error("Invalid LifeLog month index");
    seen.add(day.day);
    const [originalFile, summaryFile] = await Promise.all([
      read(day.original),
      read(day.summary),
    ]);
    const original = day.entries.length ? originalFile : "";
    const summary = day.hasSummary ? summaryFile : "";
    let offset = 0;
    const entries = day.entries.map(({ at, length }, index) => {
      if (index) {
        if (!original.startsWith(divider, offset))
          throw Error("Invalid LifeLog Markdown boundaries");
        offset += divider.length;
      }
      const text = original.slice(offset, offset + length);
      offset += length;
      return { at, text };
    });
    if (offset !== original.length)
      throw Error("Invalid LifeLog Markdown length");
    days.push(
      content.parse({ day: day.day, entries, summary, stale: day.stale }),
    );
  }
  return { ...shard, days };
}
