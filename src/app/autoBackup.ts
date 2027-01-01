import Dexie from "dexie";
import { flushEditors } from "./backupFlush";
import { buildBackup, collectBackup } from "../infra/export/snapshot";
import { saveSnapshot } from "../infra/export/snapshots";
import { hasToken } from "../infra/sync/config";
import { sync } from "../infra/sync/engine";
import { interfaceStyle, theme } from "./theme";
import { language } from "./language";
import { readProfile } from "./Profile";
import { config } from "./Model";

export type AutoBackupResult = {
  at: number;
  days: number;
  local: boolean;
  remote: boolean;
  remotePending?: boolean;
  remoteError?: string;
  skippedPhotos?: number;
  error?: string;
};

/** 最近一次自动备份的结果，界面靠它提示失败。 */
let state: AutoBackupResult | undefined;
const listeners = new Set<() => void>();

export function subscribeAutoBackup(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function autoBackupState() {
  return state;
}

function publish(next: AutoBackupResult) {
  state = next;
  listeners.forEach((fn) => fn());
}

/**
 * 升级前的自动备份：先把正在编辑的内容落盘，再打包一份 ZIP 存到本机，
 * 如果配了 GitHub 私有仓库，同时上传一份。任何一步失败都不影响升级。
 */
export async function autoBackup(
  options: {
    download?: boolean;
    remote?: boolean;
  } = {},
): Promise<AutoBackupResult> {
  const result: AutoBackupResult = {
    at: Date.now(),
    days: 0,
    local: false,
    remote: false,
  };
  try {
    await flushEditors();
    const payload = await collectBackup();
    result.days = payload.records.length;
    const { blob, skippedPhotos } = await buildBackup({
      ...payload,
      cloud: config.model ? config : undefined,
      extras: {
        ...payload.extras,
        settings: {
          language: language(),
          theme: theme(),
          style: interfaceStyle(),
          profile: readProfile(),
        },
      },
    });
    result.skippedPhotos = skippedPhotos;
    await saveSnapshot(blob, result.days, skippedPhotos);
    result.local = true;
    if (options.download) downloadBlob(blob);
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
  }
  if (options.remote && hasToken()) {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const remote = await Promise.race([
        sync({
          language: language(),
          theme: theme(),
          style: interfaceStyle(),
          profile: readProfile(),
        }),
        new Promise<undefined>((resolve) => {
          deadline = setTimeout(() => resolve(undefined), 4000);
        }),
      ]);
      result.remote = remote?.pending === 0;
      result.remotePending = !result.remote;
    } catch (error) {
      result.remoteError =
        error instanceof Error ? error.message : String(error);
    } finally {
      if (deadline) clearTimeout(deadline);
    }
  }
  publish(result);
  return result;
}

/** 把备份存成一个文件，交给浏览器下载。 */
export function downloadBlob(blob: Blob, name?: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download =
    name ?? "LifeLog-" + new Date().toISOString().slice(0, 10) + "-auto.zip";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

/** 十分钟内最多打一份，避免频繁打包。 */
const gap = 10 * 60 * 1000;
/** 数据变化后等一会儿再打包，避开连续敲字。 */
const delay = 8000;
/** 一直写个不停时，最多等这么久就必须打一份。 */
const maxWait = 60000;
/** 数据有变化就延迟打一份本机备份，升级或崩溃前总有一份是近的。 */
export function startAutoBackup() {
  const changed = (keys: Record<string, unknown>) =>
    Object.keys(keys).some((key) => key.startsWith("idb://LifeLogLocal/"));
  let last = 0;
  let pending = 0;
  let running = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    if (!pending || running || stopped) return;
    const now = Date.now();
    if (timer) clearTimeout(timer);
    const due = Math.max(last + gap, Math.min(now + delay, pending + maxWait));
    timer = setTimeout(
      () => {
        timer = undefined;
        pending = 0;
        running = true;
        void autoBackup().then((result) => {
          running = false;
          if (result.local) last = Date.now();
          arm();
        });
      },
      Math.max(0, due - now),
    );
  };
  const schedule = () => {
    if (!pending) pending = Date.now();
    arm();
  };
  const onChange = (keys: Record<string, unknown>) => {
    if (changed(keys)) schedule();
  };
  const visible = () => {
    if (!document.hidden) schedule();
  };
  Dexie.on("storagemutated").subscribe(onChange);
  window.addEventListener("online", schedule);
  document.addEventListener("visibilitychange", visible);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    Dexie.on("storagemutated").unsubscribe(onChange);
    window.removeEventListener("online", schedule);
    document.removeEventListener("visibilitychange", visible);
  };
}
