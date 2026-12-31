import Dexie from "dexie";
import { t } from "../../app/language";
import { range } from "../../domain/dates";
import { build, source, weekSource } from "../../features/review/reviews";
import * as gh from "../github/client";
import { db, snapshot, type Review, type Weekly } from "../db/local";
import {
  inspectImport,
  restore,
  type Choice,
  type Preview,
  type RemoteDeletion,
} from "../db/restore";
import type { BackupSettings } from "../export/schema";
import { hasToken, readRepo, readToken, type Repo } from "./config";
import {
  photoIndexName,
  pushPhotos,
  readPhotoIndex,
  restorePhotos,
} from "./photos";
import {
  assemble,
  digest,
  fileOf,
  keyOf,
  localShards,
  parse,
  serialize,
  type Shard,
} from "./shards";

type Phase = "idle" | "busy" | "conflict" | "error";

export type Status = {
  phase: Phase;
  message: string;
  lastSyncAt?: number;
  pending?: number;
};

let status: Status = { phase: "idle", message: "" };
const listeners = new Set<() => void>();

export function subscribeStatus(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getStatus() {
  return status;
}

function setStatus(next: Partial<Status>) {
  status = { ...status, ...next };
  listeners.forEach((fn) => fn());
}

const cacheKey = "lifelog-github-cache";

type Cache = {
  repo: string;
  remote: Record<string, string>;
  pushed: Record<string, string>;
  days: Record<string, string[]>;
};

function readCache(repo: Repo): Cache {
  const id = repo.owner + "/" + repo.repo;
  try {
    const value = JSON.parse(localStorage.getItem(cacheKey) ?? "{}");
    if (value && value.repo === id)
      return {
        repo: id,
        remote: value.remote ?? {},
        pushed: value.pushed ?? {},
        days: value.days ?? {},
      };
  } catch {
    /* 缓存损坏时重新同步 */
  }
  return { repo: id, remote: {}, pushed: {}, days: {} };
}

function writeCache(cache: Cache) {
  try {
    localStorage.setItem(cacheKey, JSON.stringify(cache));
  } catch {
    /* 缓存写不进去不影响同步本身 */
  }
}

async function credentials() {
  const repo = readRepo();
  if (!repo.owner || !repo.repo)
    throw Error(t("请先填写仓库信息。", "Fill in the repository first."));
  const { token, lost } = await readToken(repo);
  if (lost)
    throw Error(
      t(
        "本机密钥已丢失，可能清除了网站数据，请重新填写访问令牌。",
        "The device key is gone, maybe the site data was cleared. Enter the access token again.",
      ),
    );
  if (!token)
    throw Error(t("请先填写访问令牌。", "Enter the access token first."));
  return { repo, token };
}

/** 确认仓库存在、可访问、是私有仓库，并且令牌能写入目标分支。 */
export async function verify(repo: Repo, token: string) {
  const details = await gh.info(repo, token);
  if (!details.private)
    throw Error(
      t(
        "目标仓库不是私有仓库，已停止同步。请改用专用的私有仓库。",
        "That repository is not private, so sync stopped. Use a dedicated private repository.",
      ),
    );
  if (details.permissions && !details.permissions.push)
    throw Error(
      t(
        "这个令牌没有该仓库的写入权限，请给令牌勾选 Contents 的读写权限。",
        "This token cannot write to that repository. Grant it Contents read and write.",
      ),
    );
  const list = await gh.branches(repo, token);
  if (!list.length) {
    // 空仓库还没有任何分支，第一次上传会用默认分支建出第一个文件。
    if (repo.branch !== details.default_branch)
      throw Error(
        t(
          "空仓库只能用默认分支 " + details.default_branch + "，请改分支名。",
          "An empty repository can only use the default branch " +
            details.default_branch +
            ". Change the branch.",
        ),
      );
    return { ...details, empty: true };
  }
  if (!list.includes(repo.branch))
    throw Error(
      t(
        "找不到分支 " + repo.branch + "，可用分支：" + list.join("、"),
        "Branch " +
          repo.branch +
          " not found. Available branches: " +
          list.join(", "),
      ),
    );
  return { ...details, empty: false };
}

export type Pull = {
  plan: Preview;
  remote: Record<string, string>;
  days: Record<string, string[]>;
  /** 云端更新过的周记和总结；确认后才会覆盖本机。 */
  updates: { weeks: Weekly[]; reviews: Review[] };
  /** 云端已经删掉、本机还留着的天。 */
  deleted: RemoteDeletion[];
  /** 不是 LifeLog 分片的文件，已跳过。 */
  skipped: string[];
  photoBackup?: {
    repo: Repo;
    index: Awaited<ReturnType<typeof readPhotoIndex>>;
  };
};

/** 拉取远端分片并生成导入预览；本地不会因为拉取而改变。 */
export async function pull(): Promise<Pull> {
  const { repo, token } = await credentials();
  await verify(repo, token);
  const files = await gh.listFiles(repo, token, gh.folder);
  const cache = readCache(repo);
  const remote: Record<string, string> = {};
  const days: Record<string, string[]> = {};
  const shards: Shard[] = [];
  const skipped: string[] = [];
  let photoBackup: Pull["photoBackup"];
  for (const file of files) {
    if (file.name === photoIndexName) {
      photoBackup = {
        repo,
        index: await readPhotoIndex(repo, token, file.sha),
      };
      continue;
    }
    remote[file.name] = file.sha;
    const known = cache.days[file.name];
    if (known && cache.remote[file.name] === file.sha) {
      days[file.name] = known;
      continue;
    }
    const text = await gh.readBlob(repo, token, file.sha);
    try {
      const shard = parse(keyOf(file.name), text);
      shards.push(shard);
      days[file.name] = shard.days.map((day) => day.day);
    } catch {
      // 不是 LifeLog 的分片就跳过，不让一个多余的文件卡住整个同步。
      skipped.push(file.name);
    }
  }

  const { records, extras } = assemble(shards);
  const localWeeks = await db.weeks.toArray();
  const localReviews = await db.reviews.toArray();
  const weekMap = new Map(localWeeks.map((week) => [week.start, week]));
  const reviewMap = new Map(localReviews.map((review) => [review.id, review]));
  const freshWeeks: Weekly[] = [];
  const freshReviews: Review[] = [];
  const updates: Pull["updates"] = { weeks: [], reviews: [] };
  for (const week of extras.weeks) {
    const local = weekMap.get(week.start);
    if (!local) freshWeeks.push(week);
    else if (Date.parse(week.updated) > Date.parse(local.updated))
      updates.weeks.push(week);
  }
  for (const review of extras.reviews) {
    const local = reviewMap.get(review.id);
    if (!local) freshReviews.push(review);
    else if ((review.generatedAt ?? 0) > (local.generatedAt ?? 0))
      updates.reviews.push(review);
  }

  const plan = await inspectImport(records, {
    ...extras,
    weeks: freshWeeks,
    reviews: freshReviews,
  });

  // 云端删掉的日子要能传回本机，否则删除不会同步到另一台设备。
  const deleted: RemoteDeletion[] = [];
  for (const file of files) {
    if (file.name === photoIndexName) continue;
    const previous = cache.days[file.name];
    if (!previous) continue;
    const current = new Set(days[file.name] ?? []);
    for (const day of previous) {
      if (current.has(day)) continue;
      const page = await db.pages.get(day);
      if (page)
        deleted.push({
          day,
          local: snapshot(page),
          version: page.version,
        });
    }
  }
  plan.deleted = deleted;

  return { plan, remote, days, updates, deleted, skipped, photoBackup };
}

/** 解析周记来源里的日期列表，用来判断远端周记是否还对应当前原文。 */
function weekDays(value: string | undefined) {
  if (!value) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed)) return undefined;
  const [head, ...rest] = parsed as unknown[];
  if (head !== "daily") return undefined;
  return rest.map((item) => (Array.isArray(item) ? String(item[0]) : ""));
}

/**
 * 导入的周记和总结带有来源设备上的版本号，直接用会一律显示为过期。
 * 这里按本机原文重新计算来源；内容对不上时标为过期，等待重新生成。
 */
async function refreshSources(plan: Preview) {
  const extras = plan.extras;
  if (!extras?.weeks?.length && !extras?.reviews?.length) return;
  const pages = await db.pages.toArray();
  const weeks = await db.weeks.toArray();
  const reviews = await db.reviews.toArray();
  const cache = new Map(reviews.map((review) => [review.id, review]));
  await db.transaction("rw", db.weeks, db.reviews, async () => {
    for (const week of extras.weeks ?? []) {
      const current = await db.weeks.get(week.start);
      if (!current) continue;
      const end = range(week.start, "week").to;
      const days = pages.filter(
        (page) => page.day >= week.start && page.day <= end,
      );
      const expected = weekDays(current.source);
      const same =
        !!expected &&
        expected.length === days.length &&
        expected.every((day, index) => day === days[index]!.day);
      await db.weeks.put({
        ...current,
        source: same ? weekSource(days) : "",
      });
    }
    for (const review of extras.reviews ?? []) {
      const current = await db.reviews.get(review.id);
      if (!current) continue;
      const rebuilt = source(build(review.id, pages, cache, weeks));
      await db.reviews.put({
        ...current,
        source: rebuilt === current.source ? rebuilt : "",
      });
    }
  });
}

/** 应用拉取结果；确认之后才会写入本地并记下远端版本。 */
export async function apply(
  pulled: Pull,
  choices: Record<string, Choice>,
  restoreSettings?: (value: BackupSettings) => void,
  acceptUpdates = false,
) {
  const photoTarget = pulled.photoBackup && (await credentials());
  if (photoTarget && pulled.photoBackup) {
    const { repo } = photoTarget;
    const source = pulled.photoBackup.repo;
    if (
      repo.owner !== source.owner ||
      repo.repo !== source.repo ||
      repo.branch !== source.branch
    )
      throw Error(
        t(
          "GitHub 仓库设置已改变，请重新同步。",
          "The GitHub repository changed. Sync again.",
        ),
      );
  }
  const plan = pulled.plan;
  if (acceptUpdates) {
    plan.extras = {
      ...plan.extras,
      weeks: [...(plan.extras?.weeks ?? []), ...pulled.updates.weeks],
      reviews: [...(plan.extras?.reviews ?? []), ...pulled.updates.reviews],
    };
    // 用户勾选过的周记和总结允许覆盖本机的同名记录。
    plan.replace = {
      weeks: pulled.updates.weeks.map((week) => week.start),
      reviews: pulled.updates.reviews.map((review) => review.id),
    };
  }
  const count = await restore(plan, choices);
  if (photoTarget && pulled.photoBackup)
    await restorePhotos(
      photoTarget.repo,
      photoTarget.token,
      pulled.photoBackup.index,
    );
  if (plan.extras?.settings && restoreSettings)
    restoreSettings(plan.extras.settings);
  await refreshSources(plan);
  const cache = readCache(readRepo());
  cache.remote = { ...cache.remote, ...pulled.remote };
  cache.days = pulled.days;
  writeCache(cache);
  return count;
}

/** 上传本地分片；内容没有变化的分片不会重复上传。 */
export async function push(settings?: BackupSettings): Promise<number> {
  const { repo, token } = await credentials();
  const files = await gh.listFiles(repo, token, gh.folder);
  const shas = new Map(files.map((file) => [file.name, file.sha]));
  const cache = readCache(repo);
  let count = 0;
  for (const shard of await localShards(settings)) {
    const name = fileOf(shard.key);
    const mark = await digest(shard);
    if (cache.pushed[name] === mark) continue;
    const written = await gh.writeFile(
      repo,
      token,
      gh.folder + "/" + name,
      serialize(shard),
      shas.get(name),
    );
    shas.set(name, written.sha);
    cache.pushed[name] = mark;
    cache.remote[name] = written.sha;
    cache.days[name] = shard.days.map((day) => day.day);
    count++;
  }
  writeCache(cache);
  return count + (await pushPhotos(repo, token, shas.get(photoIndexName)));
}

type SyncResult = {
  plan: Preview;
  pulled: Pull;
  applied: number;
  pushed: number;
  conflicts: number;
  updates: number;
  deleted: number;
  skipped: string[];
};

/** 一次完整同步：先拉取，有需要确认的内容就停下来，否则写入并上传。 */
export async function sync(settings?: BackupSettings): Promise<SyncResult> {
  const pulled = await pull();
  const conflicts = pulled.plan.conflicts.length;
  const updates = pulled.updates.weeks.length + pulled.updates.reviews.length;
  const deleted = pulled.deleted.length;
  if (conflicts || updates || deleted)
    return {
      plan: pulled.plan,
      pulled,
      applied: 0,
      pushed: 0,
      conflicts,
      updates,
      deleted,
      skipped: pulled.skipped,
    };
  const applied = await apply(pulled, {});
  const pushed = await push(settings);
  return {
    plan: pulled.plan,
    pulled,
    applied,
    pushed,
    conflicts: 0,
    updates: 0,
    deleted: 0,
    skipped: pulled.skipped,
  };
}

function describeError(error: unknown) {
  if (error instanceof Error) return error.message;
  return t("同步失败。", "The sync failed.");
}

let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let queued = false;

async function run() {
  if (running) {
    queued = true;
    return;
  }
  running = true;
  setStatus({ phase: "busy", message: t("正在同步…", "Syncing…") });
  try {
    const result = await sync();
    const pending = result.conflicts + result.updates + result.deleted;
    if (pending)
      setStatus({
        phase: "conflict",
        message: t(
          "需要确认：" +
            (result.conflicts ? result.conflicts + " 天内容不同" : "") +
            (result.updates
              ? " " + result.updates + " 篇周记或总结有更新"
              : "") +
            (result.deleted ? " " + result.deleted + " 天在云端被删除" : "") +
            "。请在「GitHub 同步」里处理。",
          "Needs a decision: " +
            (result.conflicts ? result.conflicts + " days differ" : "") +
            (result.updates
              ? " " + result.updates + " weekly journals or summaries updated"
              : "") +
            (result.deleted
              ? " " + result.deleted + " days deleted in the cloud"
              : "") +
            ". Handle it in GitHub sync.",
        ),
        pending,
      });
    else
      setStatus({
        phase: "idle",
        message: t(
          "已同步 · 新增 " +
            result.applied +
            " 天，上传 " +
            result.pushed +
            " 个分片。",
          "Synced · " +
            result.applied +
            " days added, " +
            result.pushed +
            " shards uploaded.",
        ),
        lastSyncAt: Date.now(),
        pending: 0,
      });
  } catch (error) {
    setStatus({ phase: "error", message: describeError(error) });
  } finally {
    running = false;
    if (queued) {
      queued = false;
      schedule(2000);
    }
  }
}

/** 数据变化后延迟同步，避免每敲一个字就请求一次。 */
export function schedule(delay = 8000) {
  if (!hasToken()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void run();
  }, delay);
}

function observe() {
  const parts = (changed: Record<string, unknown>) =>
    Object.keys(changed).some((key) => key.startsWith("idb://LifeLogLocal/"));
  Dexie.on("storagemutated").subscribe(parts);
  const wake = () => schedule(1500);
  const visible = () => {
    if (!document.hidden) wake();
  };
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", visible);
  schedule(5000);
  return () => {
    Dexie.on("storagemutated").unsubscribe(parts);
    window.removeEventListener("online", wake);
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", visible);
  };
}

/** 启动自动同步；返回停止函数。 */
export function startAutoSync() {
  return observe();
}
