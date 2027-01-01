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
import { monthIndex, monthOf, publishMonth, readMonth } from "./markdown";

type Phase = "idle" | "busy" | "conflict" | "error";

export type Status = {
  phase: Phase;
  message: string;
  lastSyncAt?: number;
  pending?: number;
  preview?: Pull;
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

const cacheKey = "lifelog-github-cache-markdown";

type Cache = {
  repo: string;
  remote: Record<string, string>;
  pushed: Record<string, string>;
  days: Record<string, string[]>;
};

function readCache(repo: Repo): Cache {
  const id = repo.owner + "/" + repo.repo + "/" + repo.branch;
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
        `找不到分支 ${repo.branch}。可用分支：${list.join("、")}。请先在备份仓库创建 ${repo.branch}，或填写已有分支。`,
        `Branch ${repo.branch} does not exist. Available branches: ${list.join(", ")}. Create ${repo.branch} in the backup repository or enter an existing branch.`,
      ),
    );
  return { ...details, empty: false };
}

export type Pull = {
  repo: Repo;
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
    index: Awaited<ReturnType<typeof readPhotoIndex>>;
  };
};

/** 拉取远端分片并生成导入预览；本地不会因为拉取而改变。 */
export async function pull(): Promise<Pull> {
  const { repo, token } = await credentials();
  return compare(repo, token);
}

async function compare(repo: Repo, token: string): Promise<Pull> {
  const { empty } = await verify(repo, token);
  const files = empty ? [] : await gh.listFiles(repo, token);
  const cache = readCache(repo);
  const remote = Object.fromEntries(files.map(({ name, sha }) => [name, sha]));
  const days: Record<string, string[]> = {};
  const shards: Shard[] = [];
  const skipped: string[] = [];
  let photoBackup: Pull["photoBackup"];
  for (const file of files) {
    if (file.name === photoIndexName) {
      photoBackup = {
        index: await readPhotoIndex(repo, token, file.sha),
      };
      continue;
    }
    if (!file.name.endsWith(".json")) continue;
    const month = monthOf(file.name);
    const key = month ?? keyOf(file.name);
    const target = monthIndex(key) ?? file.name;
    if (file.name !== target && Object.hasOwn(remote, target)) continue;
    const known = cache.days[target];
    if (known && cache.remote[file.name] === file.sha) {
      days[target] = known;
      continue;
    }
    const text = await gh.readBlob(repo, token, file.sha);
    try {
      const shard = month
        ? await readMonth(month, text, repo, token)
        : parse(key, text);
      shards.push(shard);
      days[target] = shard.days.map((day) => day.day);
    } catch {
      // 不是 LifeLog 的分片就跳过，不让一个多余的文件卡住整个同步。
      skipped.push(target);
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
  for (const [name, previous] of Object.entries(cache.days)) {
    if (skipped.includes(name)) continue;
    const current = new Set(days[name] ?? []);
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

  return { repo, plan, remote, days, updates, deleted, skipped, photoBackup };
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

function ensureRepo(expected: Repo) {
  const current = readRepo();
  if (
    current.owner !== expected.owner ||
    current.repo !== expected.repo ||
    current.branch !== expected.branch
  )
    throw Error(
      t(
        "GitHub 仓库设置已改变，请重新同步。",
        "The GitHub repository changed. Sync again.",
      ),
    );
}

let restoring = false;

/** 应用拉取结果；确认之后才会写入本地并记下远端版本。 */
async function applyCompared(
  pulled: Pull,
  token: string,
  choices: Record<string, Choice>,
  restoreSettings?: (value: BackupSettings) => void,
  acceptUpdates = false,
) {
  ensureRepo(pulled.repo);
  const plan = { ...pulled.plan };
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
  restoring = true;
  try {
    const count = await restore(plan, choices);
    if (pulled.photoBackup)
      await restorePhotos(pulled.repo, token, pulled.photoBackup.index);
    if (plan.extras?.settings && restoreSettings)
      restoreSettings(plan.extras.settings);
    await refreshSources(plan);
    const cache = readCache(pulled.repo);
    const previousDays = cache.days;
    for (const name of Object.keys(cache.pushed)) {
      if (cache.remote[name] !== pulled.remote[name]) delete cache.pushed[name];
    }
    for (const name of new Set([
      ...Object.keys(cache.remote),
      ...Object.keys(pulled.remote),
    ])) {
      const month = monthOf(name);
      const index = month && monthIndex(month);
      if (index && cache.remote[name] !== pulled.remote[name])
        delete cache.pushed[index];
    }
    cache.remote = { ...pulled.remote };
    cache.days = { ...pulled.days };
    for (const name of pulled.skipped) {
      const known = previousDays[name];
      if (known) cache.days[name] = known;
      delete cache.remote[name];
    }
    writeCache(cache);
    return count;
  } finally {
    restoring = false;
  }
}

/** 上传本地分片；内容没有变化的分片不会重复上传。 */
async function pushCompared(
  pulled: Pull,
  token: string,
  settings?: BackupSettings,
): Promise<number> {
  const { repo } = pulled;
  ensureRepo(repo);
  await verify(repo, token);
  const cache = readCache(repo);
  const shards = await localShards(settings);
  const skipped = new Set(pulled.skipped);
  const path = (key: string) => monthIndex(key) ?? fileOf(key);
  const collision = shards.find((shard) => skipped.has(path(shard.key)));
  if (collision) {
    const name = path(collision.key);
    throw Error(
      t(
        "GitHub 中的 " + name + " 不是有效的 LifeLog 分片，请检查仓库。",
        name + " on GitHub is not a valid LifeLog shard. Check the repository.",
      ),
    );
  }
  let count = 0;
  for (const shard of shards) {
    const name = path(shard.key);
    const mark = await digest(shard);
    const sha = Object.hasOwn(pulled.remote, name)
      ? pulled.remote[name]
      : undefined;
    if (sha && cache.remote[name] === sha && cache.pushed[name] === mark)
      continue;
    const text = monthIndex(shard.key)
      ? await publishMonth(
          shard,
          pulled.remote,
          async (document, text, sha) => {
            ensureRepo(repo);
            const written = await gh.writeFile(
              repo,
              token,
              gh.folder + "/" + document,
              text,
              sha,
            );
            cache.remote[document] = written.sha;
            return written.sha;
          },
        )
      : serialize(shard);
    if (!sha && monthIndex(shard.key)) {
      const legacy = fileOf(shard.key);
      const current = await gh.fileInfo(repo, token, gh.folder + "/" + legacy);
      if (current?.sha !== pulled.remote[legacy])
        throw Error(
          t(
            "旧版云端分片已被修改，请重新同步。",
            "The legacy remote shard changed. Sync again.",
          ),
        );
    }
    ensureRepo(repo);
    const written = await gh.writeFile(
      repo,
      token,
      gh.folder + "/" + name,
      text,
      sha,
    );
    cache.pushed[name] = mark;
    cache.remote[name] = written.sha;
    cache.days[name] = shard.days.map((day) => day.day);
    writeCache(cache);
    count++;
  }
  ensureRepo(repo);
  return count + (await pushPhotos(repo, token, pulled.remote[photoIndexName]));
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
  pending: number;
};

function previewResult(pulled: Pull, reviewSettings = false): SyncResult {
  const conflicts = pulled.plan.conflicts.length;
  const updates = pulled.updates.weeks.length + pulled.updates.reviews.length;
  const deleted = pulled.deleted.length;
  return {
    plan: pulled.plan,
    pulled,
    applied: 0,
    pushed: 0,
    conflicts,
    updates,
    deleted,
    skipped: pulled.skipped,
    pending:
      conflicts +
      updates +
      deleted +
      pulled.plan.drafts.length +
      Number(reviewSettings && !!pulled.plan.extras?.settings),
  };
}

let currentRun = Promise.resolve();

function serializeRun<T>(task: () => Promise<T>): Promise<T> {
  const result = currentRun.then(task);
  currentRun = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function report(task: () => Promise<SyncResult>) {
  setStatus({ phase: "busy", message: t("正在同步…", "Syncing…") });
  try {
    const result = await task();
    if (result.pending) {
      setStatus({
        phase: "conflict",
        message: t(
          "同步需要确认。请在「GitHub 同步」查看预览。",
          "Sync needs confirmation. Review the preview in GitHub sync.",
        ),
        pending: result.pending,
        preview: result.pulled,
      });
    } else {
      const unchanged = result.applied === 0 && result.pushed === 0;
      setStatus({
        phase: "idle",
        message: unchanged
          ? t(
              "已同步 · 已是最新，没有需要上传的内容。",
              "Synced · Already up to date. Nothing to upload.",
            )
          : t(
              "已同步 · 写入 " +
                result.applied +
                " 天，上传 " +
                result.pushed +
                " 个分片。",
              "Synced · " +
                result.applied +
                " days written, " +
                result.pushed +
                " shards uploaded.",
            ),
        lastSyncAt: Date.now(),
        pending: 0,
        preview: undefined,
      });
    }
    return result;
  } catch (error) {
    setStatus({
      phase: "error",
      message:
        error instanceof Error
          ? error.message
          : t("同步失败。", "The sync failed."),
    });
    throw error;
  }
}

/** 一次完整同步：先拉取，有需要确认的内容就停下来，否则写入并上传。 */
export function sync(settings?: BackupSettings, reviewSettings = false) {
  return serializeRun(() =>
    report(async () => {
      const { repo, token } = await credentials();
      const result = previewResult(await compare(repo, token), reviewSettings);
      if (result.pending) return result;
      result.applied = await applyCompared(result.pulled, token, {});
      result.pushed = await pushCompared(result.pulled, token, settings);
      return result;
    }),
  );
}

async function checkPreview(pulled: Pull, choices: Record<string, Choice>) {
  ensureRepo(pulled.repo);
  const { repo, token } = await credentials();
  const { empty } = await verify(repo, token);
  const files = empty ? [] : await gh.listFiles(repo, token);
  if (
    files.length !== Object.keys(pulled.remote).length ||
    files.some(({ name, sha }) => pulled.remote[name] !== sha)
  )
    throw Error(
      t(
        "远端文件已被修改，请重新同步。",
        "The remote files changed. Sync again.",
      ),
    );
  if (
    pulled.plan.drafts.length ||
    pulled.plan.conflicts.some(({ local }) => !choices[local.day]) ||
    pulled.deleted.some(({ day }) => !choices[day])
  )
    throw Error(
      t(
        "请先处理草稿或选择冲突处理方式。",
        "Resolve the drafts or choose how to handle the conflicts first.",
      ),
    );
  return token;
}

export function apply(
  pulled: Pull,
  choices: Record<string, Choice>,
  restoreSettings?: (value: BackupSettings) => void,
  acceptUpdates = false,
) {
  return serializeRun(async () => {
    const token = await checkPreview(pulled, choices);
    return applyCompared(
      pulled,
      token,
      choices,
      restoreSettings,
      acceptUpdates,
    );
  });
}

export function confirm(
  pulled: Pull,
  choices: Record<string, Choice>,
  options: {
    settings?: () => BackupSettings;
    restoreSettings?: (value: BackupSettings) => void;
    acceptUpdates?: boolean;
  } = {},
) {
  return serializeRun(() =>
    report(async () => {
      const token = await checkPreview(pulled, choices);
      const applied = await applyCompared(
        pulled,
        token,
        choices,
        options.restoreSettings,
        options.acceptUpdates,
      );
      const pushed = await pushCompared(pulled, token, options.settings?.());
      return { ...previewResult(pulled), applied, pushed, pending: 0 };
    }),
  );
}

let timer: ReturnType<typeof setTimeout> | undefined;
let scheduledAt: number;
let running = false;
let queued = false;

async function run() {
  if (running) {
    queued = true;
    return;
  }
  running = true;
  try {
    await sync();
  } catch {
    // 同步失败已由状态订阅者接收。
  } finally {
    running = false;
    if (queued) {
      queued = false;
      if (!timer) schedule(2000);
    }
  }
}

/** 数据变化后延迟同步，避免每敲一个字就请求一次。 */
export function schedule(delay = 8000) {
  if (!hasToken()) return;
  const now = Date.now();
  if (timer) clearTimeout(timer);
  else scheduledAt = now;
  timer = setTimeout(
    () => {
      timer = undefined;
      void run();
    },
    Math.max(0, Math.min(delay, scheduledAt + 60000 - now)),
  );
}

function observe() {
  const parts = (changed: Record<string, unknown>) => {
    // 导入期间的写入由本次随后读取的本机快照包含。
    if (
      !restoring &&
      Object.keys(changed).some((key) =>
        key.startsWith("idb://" + db.name + "/"),
      )
    )
      schedule();
  };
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
    if (timer) clearTimeout(timer);
    timer = undefined;
    queued = false;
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
