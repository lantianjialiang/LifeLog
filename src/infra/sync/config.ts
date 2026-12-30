import { sealNamed, unsealNamed } from "../ai/credentials";

const storage = "lifelog-github";

export type Repo = { owner: string; repo: string; branch: string };

export type Secret = { iv: number[]; ciphertext: number[] };

type Saved = {
  owner?: string;
  repo?: string;
  branch?: string;
  secret?: Secret;
};

function read(): Saved {
  try {
    const value = JSON.parse(localStorage.getItem(storage) ?? "{}");
    return value && typeof value === "object" ? (value as Saved) : {};
  } catch {
    return {};
  }
}

export function readRepo(): Repo {
  const saved = read();
  return {
    owner: typeof saved.owner === "string" ? saved.owner : "",
    repo: typeof saved.repo === "string" ? saved.repo : "",
    branch:
      typeof saved.branch === "string" && saved.branch ? saved.branch : "main",
  };
}

export function hasToken() {
  return !!read().secret;
}

/** 令牌绑定到仓库，换仓库即失效，避免把一个仓库的令牌用到另一个仓库。 */
export function binding(repo: Repo) {
  return repo.owner + "/" + repo.repo;
}

export async function saveRepo(repo: Repo, token: string) {
  const secret = token
    ? await sealNamed("github", binding(repo), token)
    : undefined;
  localStorage.setItem(
    storage,
    JSON.stringify({ ...repo, ...(secret ? { secret } : {}) }),
  );
}

/** 返回令牌；lost 表示密文还在但本机密钥没了，需要重新填写。 */
export async function readToken(repo: Repo): Promise<{
  token: string;
  lost: boolean;
}> {
  const secret = read().secret;
  if (!secret) return { token: "", lost: false };
  try {
    return {
      token: await unsealNamed("github", binding(repo), secret),
      lost: false,
    };
  } catch {
    return { token: "", lost: true };
  }
}

export function clearRepo() {
  localStorage.removeItem(storage);
}
