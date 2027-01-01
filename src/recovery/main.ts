import { planBackupVolumes } from "../infra/export/archive";
import { backupPayload } from "../infra/export/backupPayload";
import { readDiary, readLastSnapshot } from "./read";

const form = document.querySelector<HTMLFormElement>("#rescue")!;
const month = document.querySelector<HTMLInputElement>("#month")!;
const prepare = document.querySelector<HTMLButtonElement>("#prepare")!;
const snapshot = document.querySelector<HTMLButtonElement>("#snapshot")!;
const status = document.querySelector<HTMLElement>("#status")!;
const files = document.querySelector<HTMLElement>("#files")!;
const download = document.querySelector<HTMLAnchorElement>("#download")!;
const share = document.querySelector<HTMLButtonElement>("#share")!;
const more = document.querySelector<HTMLButtonElement>("#more")!;

let volumes: ReturnType<typeof planBackupVolumes> = [];
let index = 0;
let fileName = "";
let objectUrl = "";
let file: File | undefined;

function clearDownload() {
  files.hidden = true;
  download.removeAttribute("href");
  file = undefined;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = "";
}

function showDownload(blob: Blob, name: string) {
  clearDownload();
  file = new File([blob], name, { type: "application/zip" });
  objectUrl = URL.createObjectURL(file);
  download.href = objectUrl;
  download.download = name;
  download.hidden = false;
  download.textContent = "下载 " + name;
  share.hidden = !navigator.share || !navigator.canShare?.({ files: [file] });
  files.hidden = false;
}

async function showVolume() {
  const volume = volumes[index];
  if (!volume) return;
  const position = index + 1;
  status.textContent = `正在生成第 ${position}/${volumes.length} 卷…`;
  const blob = await volume.pack();
  const part =
    volumes.length > 1 ? `-part-${position}-of-${volumes.length}` : "";
  showDownload(blob, fileName + part + ".zip");
  more.hidden = position === volumes.length;
  status.textContent =
    volumes.length > 1
      ? `第 ${position}/${volumes.length} 卷已准备好。请先确认本卷已保存，再准备下一卷。每卷均可单独导入。`
      : "备份已准备好。请下载，或分享到「文件」，并确认文件已保存。";
  if (more.hidden) volumes = [];
}

async function run(action: () => Promise<void>) {
  prepare.disabled = true;
  snapshot.disabled = true;
  more.disabled = true;
  try {
    await action();
  } catch (error) {
    const detail = error instanceof Error ? " " + error.message : "";
    status.textContent =
      "这次未能准备备份。可以分月重试，或查找本机自动备份。" + detail;
  } finally {
    prepare.disabled = false;
    snapshot.disabled = false;
    more.disabled = false;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  clearDownload();
  volumes = [];
  void run(async () => {
    const scope = month.value.trim();
    if (scope && !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(scope)) {
      status.textContent = "请输入有效月份，例如 2026-12。";
      return;
    }
    status.textContent = "正在读取本机日记和照片…";
    const rows = await readDiary(scope);
    const payload = rows && backupPayload(rows, scope || undefined);
    if (
      !payload ||
      ![
        payload.records,
        payload.extras.weeks,
        payload.extras.reviews,
        payload.extras.drafts,
        payload.extras.trash,
        payload.extras.photos,
        payload.extras.deletedPhotos,
      ].some((items) => items?.length)
    ) {
      status.textContent = scope
        ? "这个月没有可导出的记录。请换一个月份或尝试本机自动备份。"
        : "当前存储中没有可导出的日记。请确认是在原来的主屏幕应用中打开。";
      return;
    }
    volumes = planBackupVolumes(payload);
    index = 0;
    fileName =
      "LifeLog-recovery-" + (scope || new Date().toISOString().slice(0, 10));
    await showVolume();
  });
});

more.addEventListener("click", () => {
  clearDownload();
  void run(async () => {
    index++;
    try {
      await showVolume();
    } catch (error) {
      index--;
      files.hidden = false;
      download.hidden = true;
      share.hidden = true;
      throw error;
    }
  });
});

snapshot.addEventListener("click", () => {
  clearDownload();
  volumes = [];
  void run(async () => {
    status.textContent = "正在查找本机自动备份…";
    const last = await readLastSnapshot();
    if (!last) {
      status.textContent = "当前存储中没有找到自动备份。";
      return;
    }
    const date = new Date(last.at);
    showDownload(
      new Blob([last.data], { type: "application/zip" }),
      "LifeLog-snapshot-" + date.toISOString().slice(0, 10) + ".zip",
    );
    more.hidden = true;
    status.textContent =
      `找到 ${date.toLocaleString()} 的快照，共 ${last.days} 天。` +
      (last.skippedPhotos ? `有 ${last.skippedPhotos} 张照片未写入。` : "") +
      "请确认下载的文件已保存。";
  });
});

share.addEventListener("click", () => {
  if (!file) return;
  void navigator.share({ files: [file] }).catch((error: unknown) => {
    if (!(error instanceof DOMException) || error.name !== "AbortError")
      status.textContent =
        "系统未能分享此文件。请用下载按钮后在「文件」中保存。";
  });
});

prepare.disabled = false;
snapshot.disabled = false;
status.textContent = "可以直接导出当前日记，也可以取回上一次本机自动备份。";
