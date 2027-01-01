import { z } from "zod";
import { t } from "../../app/language";

export type Repo = { owner: string; repo: string; branch: string };

/** 仓库内保存日记的目录，与源码仓库相互独立。 */
export const folder = "lifelog";

const api = "https://api.github.com";

export class GitHubError extends Error {
  readonly status: number;
  readonly retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const repoSchema = z.object({
  private: z.boolean(),
  default_branch: z.string().min(1),
  permissions: z.object({ push: z.boolean(), pull: z.boolean() }).optional(),
});

const fileSchema = z.object({
  name: z.string(),
  sha: z.string(),
  size: z.number(),
});

const blobSchema = z.object({
  content: z.string(),
  encoding: z.string(),
});

const writeSchema = z.object({
  content: z.object({ sha: z.string() }),
});

function segment(value: string) {
  return encodeURIComponent(value);
}

function repoUrl(repo: Repo) {
  return api + "/repos/" + segment(repo.owner) + "/" + segment(repo.repo);
}

function pathUrl(repo: Repo, path: string) {
  return repoUrl(repo) + "/contents/" + path.split("/").map(segment).join("/");
}

function describe(reply: Response, missing?: string) {
  const status = reply.status;
  const remaining = reply.headers.get("x-ratelimit-remaining");
  const reset = reply.headers.get("x-ratelimit-reset");
  const wait = reset
    ? Math.max(0, Number(reset) * 1000 - Date.now())
    : undefined;
  if (status === 401)
    return new GitHubError(
      status,
      t(
        "访问令牌无效或已过期，请重新填写。",
        "The access token is invalid or expired. Enter it again.",
      ),
    );
  if (status === 403 || status === 429)
    return remaining === "0" || status === 429
      ? new GitHubError(
          status,
          t(
            "GitHub 请求次数已用尽，请稍后再试。",
            "The GitHub rate limit is reached. Try again later.",
          ),
          wait,
        )
      : new GitHubError(
          status,
          t(
            "没有该仓库的读写权限，请检查令牌权限。",
            "No read/write access to that repository. Check the token permissions.",
          ),
        );
  if (status === 404)
    return new GitHubError(
      status,
      missing ??
        t(
          "远端备份文件不存在或无法访问，请重新同步。",
          "A remote backup file is missing or inaccessible. Sync again.",
        ),
    );
  if (status === 409)
    return new GitHubError(
      status,
      t(
        "远端文件已被修改，请重新同步。",
        "The remote file changed. Sync again.",
      ),
    );
  if (status === 422)
    return new GitHubError(
      status,
      t("GitHub 拒绝了这次写入。", "GitHub rejected the write."),
    );
  if (status >= 500)
    return new GitHubError(
      status,
      t("GitHub 服务暂时不可用。", "GitHub is temporarily unavailable."),
    );
  return new GitHubError(
    status,
    t("GitHub 请求失败。", "The GitHub request failed."),
  );
}

async function call(
  repo: Repo,
  token: string,
  url: string,
  init: RequestInit = {},
) {
  let reply: Response;
  try {
    reply = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.headers as Record<string, string> | undefined),
      },
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new GitHubError(
      0,
      t(
        "无法连接 GitHub，请检查网络。",
        "Could not reach GitHub. Check the network.",
      ),
    );
  }
  if (reply.url && !reply.url.startsWith(api + "/"))
    throw new GitHubError(
      0,
      t("GitHub 返回了意外的地址。", "GitHub returned an unexpected address."),
    );
  return reply;
}

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x2000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  return btoa(binary);
}

function fromBase64(value: string) {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

/** 读取仓库信息，同时确认它是私有仓库。 */
export async function info(repo: Repo, token: string) {
  const reply = await call(repo, token, repoUrl(repo));
  if (!reply.ok)
    throw describe(
      reply,
      t(
        `找不到私有备份仓库 ${repo.owner}/${repo.repo}，或当前令牌无法访问。请核对仓库名称，并确认令牌已授权该仓库及 Contents 读写权限。`,
        `Private backup repository ${repo.owner}/${repo.repo} was not found or is inaccessible. Check the name and grant the token Contents read/write access to that repository.`,
      ),
    );
  const data = repoSchema.safeParse(await reply.json().catch(() => null));
  if (!data.success)
    throw new GitHubError(
      reply.status,
      t("无法读取仓库信息。", "Could not read the repository information."),
    );
  return data.data;
}

/** 列出仓库的分支；空仓库返回空数组。 */
export async function branches(repo: Repo, token: string): Promise<string[]> {
  const reply = await call(
    repo,
    token,
    repoUrl(repo) + "/branches?per_page=100",
  );
  if (!reply.ok)
    throw describe(
      reply,
      t(
        `已找到仓库 ${repo.owner}/${repo.repo}，但无法读取分支列表。请检查令牌对该仓库的 Contents 权限。`,
        `Repository ${repo.owner}/${repo.repo} was found, but its branches could not be read. Check the token's Contents permissions.`,
      ),
    );
  const data = z
    .array(z.object({ name: z.string() }))
    .safeParse(await reply.json().catch(() => null));
  if (!data.success)
    throw new GitHubError(
      reply.status,
      t("无法读取分支列表。", "Could not read the branch list."),
    );
  return data.data.map((branch) => branch.name);
}

const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(
    z.object({ path: z.string(), type: z.string(), sha: z.string() }),
  ),
});

/** Read the whole backup layout from one tree, at a single branch revision. */
export async function listFiles(repo: Repo, token: string) {
  const url =
    repoUrl(repo) + "/git/trees/" + segment(repo.branch) + "?recursive=1";
  const reply = await call(repo, token, url);
  if (reply.status === 404) {
    // GitHub can return 404 for the Git tree of an existing empty branch.
    const root = await call(
      repo,
      token,
      repoUrl(repo) + "/contents?ref=" + segment(repo.branch),
    );
    if (root.ok) {
      const entries: unknown = await root.json().catch(() => null);
      if (Array.isArray(entries) && entries.length === 0) return [];
    }
  }
  if (!reply.ok)
    throw describe(
      reply,
      t(
        `无法读取分支 ${repo.branch} 的备份目录。请检查该分支是否仍存在，以及令牌的 Contents 权限。`,
        `Could not read the backup tree on branch ${repo.branch}. Check that the branch still exists and that the token has Contents access.`,
      ),
    );
  const files = treeSchema.safeParse(await reply.json().catch(() => null));
  if (!files.success || files.data.truncated)
    throw new GitHubError(
      reply.status,
      t(
        "无法完整读取 GitHub 同步目录。",
        "Could not read the complete GitHub sync folder.",
      ),
    );
  const prefix = folder + "/";
  return files.data.tree
    .filter(({ type, path }) => type === "blob" && path.startsWith(prefix))
    .map(({ path, sha }) => ({ name: path.slice(prefix.length), sha }));
}

/**
 * 按 blob sha 读取文件内容。
 * 走 blob 接口而不是 contents 接口，contents 对超过 1 MB 的文件不再返回内容。
 */
export async function readBlob(
  repo: Repo,
  token: string,
  sha: string,
): Promise<string> {
  const reply = await call(
    repo,
    token,
    repoUrl(repo) + "/git/blobs/" + segment(sha),
  );
  if (!reply.ok) throw describe(reply);
  const body = blobSchema.safeParse(await reply.json().catch(() => null));
  if (!body.success || body.data.encoding !== "base64")
    throw new GitHubError(
      reply.status,
      t("无法读取远端文件。", "Could not read the remote file."),
    );
  return fromBase64(body.data.content);
}

export async function readBinaryBlob(
  repo: Repo,
  token: string,
  sha: string,
  size: number,
) {
  const reply = await call(
    repo,
    token,
    repoUrl(repo) + "/git/blobs/" + segment(sha),
    {
      headers: { Accept: "application/vnd.github.raw+json" },
    },
  );
  if (!reply.ok) throw describe(reply);
  const reader = reply.body?.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  if (reader) {
    try {
      for (
        let chunk = await reader.read();
        !chunk.done;
        chunk = await reader.read()
      ) {
        if (offset + chunk.value.length > bytes.length) {
          await reader.cancel();
          throw Error(
            t(
              "GitHub 照片文件大小不符。",
              "The GitHub photo has an unexpected size.",
            ),
          );
        }
        bytes.set(chunk.value, offset);
        offset += chunk.value.length;
      }
    } finally {
      reader.releaseLock();
    }
  }
  if (offset !== bytes.length)
    throw Error(
      t(
        "GitHub 照片文件大小不符。",
        "The GitHub photo has an unexpected size.",
      ),
    );
  return bytes.buffer;
}

export async function fileInfo(repo: Repo, token: string, path: string) {
  const reply = await call(
    repo,
    token,
    pathUrl(repo, path) + "?ref=" + segment(repo.branch),
  );
  if (reply.status === 404) return undefined;
  if (!reply.ok) throw describe(reply);
  return fileSchema.parse(await reply.json());
}

/** 新建或更新一个文件；传入 sha 时做并发保护。 */
export function writeFile(
  repo: Repo,
  token: string,
  path: string,
  text: string,
  sha?: string,
) {
  return putFile(repo, token, path, new TextEncoder().encode(text), sha);
}

export function writeBinaryFile(
  repo: Repo,
  token: string,
  path: string,
  image: ArrayBuffer,
) {
  return putFile(repo, token, path, new Uint8Array(image));
}

async function putFile(
  repo: Repo,
  token: string,
  path: string,
  bytes: Uint8Array,
  sha?: string,
) {
  const message = "LifeLog sync";
  const content = toBase64(bytes);
  const send = (branch?: string) =>
    call(repo, token, pathUrl(repo, path), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content,
        ...(branch ? { branch } : {}),
        ...(sha ? { sha } : {}),
      }),
    });
  let reply = await send(repo.branch);
  // 空仓库还没有任何分支，这时不带 branch 让 GitHub 用默认分支建第一个文件。
  if (reply.status === 404 && !sha) {
    const target = await info(repo, token);
    if (target.private && target.default_branch === repo.branch)
      reply = await send();
  }
  if (!reply.ok)
    throw describe(
      reply,
      t(
        `无法写入 ${repo.owner}/${repo.repo} 的 ${repo.branch} 分支。请检查分支是否存在，以及令牌的 Contents 读写权限。`,
        `Could not write to ${repo.owner}/${repo.repo} on branch ${repo.branch}. Check that the branch exists and the token has Contents read/write access.`,
      ),
    );
  const data = writeSchema.safeParse(await reply.json().catch(() => null));
  if (!data.success)
    throw new GitHubError(
      reply.status,
      t("GitHub 没有确认这次写入。", "GitHub did not confirm the write."),
    );
  return { sha: data.data.content.sha };
}
