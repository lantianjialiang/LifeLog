import { useEffect, useState, useSyncExternalStore } from "react";
import { flushEditors } from "./backupFlush";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { readProfile } from "./Profile";
import { theme, interfaceStyle } from "./theme";
import { language } from "./language";
import * as engine from "../infra/sync/engine";
import {
  clearRepo,
  hasToken,
  readRepo,
  saveRepo,
  type Repo,
} from "../infra/sync/config";
import type { Choice } from "../infra/db/restore";
import type { Content } from "../infra/db/local";
import type { useBackup } from "./Backup";
import "./sync.css";

type BackupState = ReturnType<typeof useBackup>;

function syncSettings() {
  return {
    language: language(),
    theme: theme(),
    style: interfaceStyle(),
    profile: readProfile(),
  };
}

function useSyncStatus() {
  return useSyncExternalStore(engine.subscribeStatus, engine.getStatus);
}

function Compare({ title, data }: { title: string; data: Content }) {
  return (
    <details className="syncComparison">
      <summary>
        {title} · {data.entries.length} {t("条", "entries")}
      </summary>
      {data.entries.map((entry, index) => (
        <div className="syncComparisonEntry" key={index}>
          <time>{new Date(entry.at).toLocaleString()}</time>
          <div className="prose">{entry.text}</div>
        </div>
      ))}
      {data.summary && (
        <div className="prose">
          {t("AI 总结", "AI summary")} · {data.summary}
        </div>
      )}
    </details>
  );
}

export function Sync({ backup }: { backup: BackupState }) {
  const saved = readRepo();
  const preferredBranch =
    /iPhone|iPad|iPod|Android|Windows Phone/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
      ? "main"
      : "b-desk-test";
  const [owner, setOwner] = useState(saved.owner);
  const [repo, setRepo] = useState(saved.repo);
  const [branch, setBranch] = useState(
    saved.owner && saved.repo ? saved.branch : preferredBranch,
  );
  const [token, setToken] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pulled, setPulled] = useState<engine.Pull>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [prefs, setPrefs] = useState(false);
  const [acceptUpdates, setAcceptUpdates] = useState(false);
  const status = useSyncStatus();
  const connected = !!saved.owner && !!saved.repo;
  const settingsChanged =
    owner.trim() !== saved.owner ||
    repo.trim() !== saved.repo ||
    branch.trim() !== saved.branch;
  useEffect(() => {
    const preview = status.preview;
    if (
      !preview ||
      preview.repo.owner !== saved.owner ||
      preview.repo.repo !== saved.repo ||
      preview.repo.branch !== saved.branch
    )
      return;
    setPulled(preview);
    setChoices({});
    setPrefs(false);
    setAcceptUpdates(false);
  }, [saved.owner, saved.repo, saved.branch, status.preview]);

  function currentRepo(): Repo {
    return { owner: owner.trim(), repo: repo.trim(), branch: branch.trim() };
  }

  async function connect() {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const target = currentRepo();
      if (!target.owner || !target.repo)
        throw Error(
          t(
            "请填写仓库所有者和仓库名。",
            "Fill in the owner and the repository name.",
          ),
        );
      if (target.owner.includes("/") || target.repo.includes("/"))
        throw Error(
          t(
            "请分开填写仓库所有者和仓库名。仓库名只填地址最后一段，分支另填。",
            "Enter the owner and repository name separately. Use the last part of the repository URL and enter the branch separately.",
          ),
        );
      if (!token.trim())
        throw Error(t("请填写访问令牌。", "Enter the access token."));
      await engine.verify(target, token.trim());
      await saveRepo(target, token.trim());
      setPulled(undefined);
      setInfo(
        t(
          "已连接私有仓库 " +
            target.owner +
            "/" +
            target.repo +
            "，同步分支 " +
            target.branch +
            "。",
          "Connected to the private repository " +
            target.owner +
            "/" +
            target.repo +
            ", syncing branch " +
            target.branch +
            ".",
        ),
      );
      setToken("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("连接失败。", "Could not connect."),
      );
    } finally {
      setBusy(false);
    }
  }

  function disconnect() {
    clearRepo();
    setOwner("");
    setRepo("");
    setBranch(preferredBranch);
    setToken("");
    setInfo("");
    setError("");
    setPulled(undefined);
  }

  async function syncNow() {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      setPulled(undefined);
      await flushEditors();
      await engine.sync(syncSettings(), true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("同步失败。", "The sync failed."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function resolve() {
    if (!pulled) return;
    setBusy(true);
    setError("");
    try {
      await engine.confirm(pulled, choices, {
        settings: syncSettings,
        restoreSettings: prefs ? backup.restoreSettings : undefined,
        acceptUpdates,
      });
      setPulled(undefined);
      setChoices({});
      setPrefs(false);
      setAcceptUpdates(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("同步失败。", "The sync failed."),
      );
    } finally {
      setBusy(false);
    }
  }

  const conflicts = pulled?.plan.conflicts ?? [];
  const deletions = pulled?.deleted ?? [];
  const updates = pulled
    ? pulled.updates.weeks.length + pulled.updates.reviews.length
    : 0;
  const pending =
    !pulled?.plan.drafts.length &&
    conflicts.every((conflict) => !!choices[conflict.local.day]) &&
    deletions.every((item) => !!choices[item.day]);

  return (
    <section className="syncPanel">
      <h2>{t(" GitHub 同步 ", " GitHub sync ")}</h2>
      <p>
        {t(
          "日记保存在本浏览器。连接专用的 GitHub 私有仓库后，日记、照片和照片说明会自动上传，换设备时也能取回。同步也包括整理稿、周记、总结、草稿和最近删除。",
          "Your diary lives in this browser. Connect a dedicated private GitHub repository to sync diary entries, photos and their details across devices. Sync also includes daily recaps, weekly journals, summaries, drafts and recently deleted entries.",
        )}
      </p>
      <p className="syncHint">
        {t(
          "请先在 GitHub 新建一个空的私有仓库，再创建 fine-grained 令牌，只勾选该仓库的 Contents 读写权限。令牌只保存在本浏览器，不会随备份导出。",
          "First create an empty private repository on GitHub, then a fine-grained token with Contents read/write for that repository only. The token stays in this browser and is never exported.",
        )}
      </p>

      <div className="syncFields">
        <label>
          {t("仓库所有者", "Owner")}
          <input
            value={owner}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="your-github-name"
            onChange={(event) => setOwner(event.target.value)}
          />
        </label>
        <label>
          {t("仓库名", "Repository")}
          <input
            value={repo}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="your-repo-name"
            onChange={(event) => setRepo(event.target.value)}
          />
        </label>
        <label>
          {t("分支", "Branch")}
          <input
            value={branch}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={preferredBranch}
            aria-describedby="sync-branch-hint"
            onChange={(event) => setBranch(event.target.value)}
          />
        </label>
        <p className="syncHint syncBranchHint" id="sync-branch-hint">
          {connected && settingsChanged
            ? t(
                "配置已更改，请先保存并连接。",
                "Save and connect before syncing with changed settings.",
              )
            : t(
                `本设备建议使用 ${preferredBranch}。测试分支应先在 GitHub 建好。`,
                `Suggested for this device: ${preferredBranch}. Create test branches on GitHub first.`,
              )}
        </p>
        <label>
          {t("访问令牌", "Access token")}
          <input
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={token}
            placeholder={t("保存后在此设备记住", "Saved on this device")}
            onChange={(event) => setToken(event.target.value)}
          />
        </label>
        <div className="syncActions">
          <button
            className="primary"
            disabled={busy}
            onClick={() => void connect()}
          >
            <ActionIcon kind="save" />
            {t(" 保存并连接 ", " Save and connect ")}
          </button>
          <button
            disabled={busy || !connected || !hasToken() || settingsChanged}
            onClick={() => void syncNow()}
          >
            <ActionIcon kind="restore" />
            {busy
              ? t(" 同步中… ", " Syncing… ")
              : t(" 立即同步 ", " Sync now ")}
          </button>
          {connected && (
            <button className="soft" disabled={busy} onClick={disconnect}>
              {t(" 断开连接 ", " Disconnect ")}
            </button>
          )}
        </div>
      </div>

      {info && (
        <p className="syncStatus" role="status">
          {info}
        </p>
      )}
      {error && (
        <p className="syncStatus" role="alert">
          {error}
        </p>
      )}
      {status.message && !error && (
        <p className="syncStatus" role="status">
          {status.message}
          {status.lastSyncAt
            ? " · " + new Date(status.lastSyncAt).toLocaleString()
            : ""}
        </p>
      )}

      {!!pulled && (
        <div className="syncPlan">
          <h3>{t("同步预览", "Sync preview")}</h3>
          <p>
            {t(
              "可新增 " +
                pulled.plan.fresh.length +
                " 天，重复 " +
                pulled.plan.identical +
                " 天，冲突 " +
                pulled.plan.conflicts.length +
                " 天。",
              "Can add " +
                pulled.plan.fresh.length +
                " days, " +
                pulled.plan.identical +
                " identical, " +
                pulled.plan.conflicts.length +
                " conflicts.",
            )}
          </p>
          {!!pulled.plan.drafts.length && (
            <p>
              {t(
                "请先保存或放弃这些日期的草稿，再重新同步：" +
                  pulled.plan.drafts.join("、"),
                "Save or discard the drafts for these dates, then sync again: " +
                  pulled.plan.drafts.join(", "),
              )}
            </p>
          )}
          {pulled.plan.extras?.settings && (
            <fieldset disabled={busy}>
              <legend>{t("云端设置", "Cloud settings")}</legend>
              <label className="syncRestore">
                <input
                  type="checkbox"
                  checked={prefs}
                  onChange={(event) => setPrefs(event.target.checked)}
                />
                {t(
                  "恢复云端的个人资料和界面设置",
                  "Restore the profile and interface settings from the cloud",
                )}
              </label>
            </fieldset>
          )}
          {!!conflicts.length && (
            <>
              <p>
                {t(
                  "请逐日选择。合并会保留两份内容并按时间排列。采用云端会覆盖本机内容，导入后无法撤销。",
                  "Choose for each day. Merging keeps both copies in time order. Using the cloud copy overwrites this device and cannot be undone.",
                )}
              </p>
              {conflicts.map(({ local, incoming }) => (
                <fieldset
                  className="syncConflict"
                  key={local.day}
                  disabled={busy}
                >
                  <legend>{local.day}</legend>
                  <Compare title={t("本机", "This device")} data={local} />
                  <Compare title={t("云端", "Cloud")} data={incoming} />
                  <select
                    aria-label={local.day + t(" 冲突处理", " conflict")}
                    value={choices[local.day] ?? ""}
                    onChange={(event) =>
                      setChoices({
                        ...choices,
                        [local.day]: event.target.value as Choice,
                      })
                    }
                  >
                    <option value="">
                      {t(" 请选择处理方式 ", " Choose an option ")}
                    </option>
                    <option value="local">
                      {t(" 保留本机 ", " Keep this device ")}
                    </option>
                    <option value="both">
                      {t(" 合并两份 ", " Merge both ")}
                    </option>
                    <option value="incoming">
                      {t(" 采用云端 ", " Use the cloud copy ")}
                    </option>
                  </select>
                </fieldset>
              ))}
            </>
          )}
          {!!pulled.skipped.length && (
            <p>
              {t(
                "仓库里这些文件不是 LifeLog 数据，已跳过：" +
                  pulled.skipped.join("、"),
                "These files in the repository are not LifeLog data and were skipped: " +
                  pulled.skipped.join(", "),
              )}
            </p>
          )}
          {!!updates && (
            <fieldset disabled={busy}>
              <legend>
                {t(
                  "云端更新过的周记和总结",
                  "Weekly journals and summaries updated in the cloud",
                )}
              </legend>
              <p>
                {t(
                  "云端的版本更新，会覆盖本机的手写内容。",
                  "The cloud copies are newer and would replace this device's text.",
                )}
              </p>
              <ul className="syncUpdates">
                {pulled.updates.weeks.map((week) => (
                  <li key={week.start}>
                    {week.start} · {t("周记", "weekly journal")}
                  </li>
                ))}
                {pulled.updates.reviews.map((review) => (
                  <li key={review.id}>
                    {review.id} · {t("总结", "summary")}
                  </li>
                ))}
              </ul>
              <label className="syncRestore">
                <input
                  type="checkbox"
                  checked={acceptUpdates}
                  onChange={(event) => setAcceptUpdates(event.target.checked)}
                />
                {t(
                  "用云端版本覆盖本机（本机版本无法恢复）",
                  "Replace this device with the cloud copies (the local text cannot be recovered)",
                )}
              </label>
            </fieldset>
          )}
          {!!deletions.length && (
            <fieldset disabled={busy}>
              <legend>
                {t("云端已删除的日子", "Days deleted in the cloud")}
              </legend>
              <p>
                {t(
                  "这些日子在云端已被删除。选择「采用云端」会把它移入本机的最近删除，仍可恢复；选择「保留本机」则会上传回去。",
                  "These days were deleted in the cloud. Using the cloud copy moves them to Recently Deleted on this device, where they can still be restored; keeping this device uploads them back.",
                )}
              </p>
              {deletions.map((item) => (
                <fieldset
                  className="syncConflict"
                  key={item.day}
                  disabled={busy}
                >
                  <legend>{item.day}</legend>
                  <Compare title={t("本机", "This device")} data={item.local} />
                  <select
                    aria-label={item.day + t(" 删除处理", " deletion")}
                    value={choices[item.day] ?? ""}
                    onChange={(event) =>
                      setChoices({
                        ...choices,
                        [item.day]: event.target.value as Choice,
                      })
                    }
                  >
                    <option value="">
                      {t(" 请选择处理方式 ", " Choose an option ")}
                    </option>
                    <option value="local">
                      {t(" 保留本机 ", " Keep this device ")}
                    </option>
                    <option value="incoming">
                      {t(" 采用云端（删除） ", " Use the cloud copy (delete) ")}
                    </option>
                  </select>
                </fieldset>
              ))}
            </fieldset>
          )}
          <div className="syncPlanActions">
            <button
              className="primary"
              disabled={busy || !pending}
              onClick={() => void resolve()}
            >
              <ActionIcon kind="check" />
              {t(" 应用并上传 ", " Apply and upload ")}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setPulled(undefined);
                setChoices({});
              }}
            >
              <ActionIcon kind="cancel" />
              {t(" 取消 ", " Cancel ")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
