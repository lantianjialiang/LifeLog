import type { ReactNode } from "react";
import { ProfileAvatar, readProfile } from "./Profile";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { version } from "../../package.json";
import { MedalLink, type useWritingStats } from "./Medals";
import { Backup, type useBackup } from "./Backup";
import { Model, useConfig } from "./Model";
import { CheckForUpdates, type useUpdates } from "./Status";
import { Trash } from "./Trash";
import { Sync } from "./Sync";
import { ActionIcon } from "./ActionIcon";
import "./settings-detail.css";
import { t, locale } from "./language";
import { compactNumber } from "./format";
import type { Theme } from "./theme";

const icons = {
  days: "m5 12 4 4L19 6",
  words: "m5 18 14-14M9 18h10",
  weeks: "M12 6c-2-2-5-2-8-1v13c3-1 6-1 8 1 2-2 5-2 8-1V5c-3-1-6-1-8 1v13",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  model: "m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z",
  backup: "M12 3v13m-4-4 4 4 4-4M5 21h14",
  appearance:
    "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0-4v1m0 16v1m9-9h-1M4 12H3m15.5-6.5-.7.7M6.2 17.8l-.7.7m13 0-.7-.7M6.2 6.2l-.7-.7",
  about: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8h.01",
  update: "M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4",
};
type IconName = keyof typeof icons;
type Panel = "model" | "backup" | "trash" | "medals" | "profile" | "sync";

export function mePanel(search: string): Panel | undefined {
  const value = new URLSearchParams(search).get("panel");
  if (
    value === "model" ||
    value === "backup" ||
    value === "trash" ||
    value === "medals" ||
    value === "profile" ||
    value === "sync"
  )
    return value;
}

function Icon({ name }: { name: IconName }) {
  return (
    <span className={"meIcon meIcon-" + name} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d={icons[name]} />
      </svg>
    </span>
  );
}

function Tile({
  name,
  title,
  detail,
  to,
  children,
}: {
  name: IconName;
  title: string;
  detail: ReactNode;
  to?: string;
  children?: ReactNode;
}) {
  const content = (
    <>
      <Icon name={name} />
      <span className="meTileText">
        <b>{title}</b>
        {typeof detail === "string" ? <small>{detail}</small> : detail}
      </span>
      {children}
    </>
  );
  return to ? (
    <Link className="meTile" to={to}>
      {content}
    </Link>
  ) : (
    <div className="meTile">{content}</div>
  );
}

function Segments<T extends string>({
  name,
  value,
  onChange,
  options,
}: {
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly (readonly [T, string])[];
}) {
  return (
    <div className="segments" role="group" aria-label={name}>
      {options.map(([code, label]) => (
        <button
          key={code}
          type="button"
          aria-pressed={value === code}
          onClick={() => onChange(code)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

type BackupState = ReturnType<typeof useBackup>;

export function Me({
  backup,
  updates,
  mode,
  stats,
  onTheme,
}: {
  backup: BackupState;
  updates: ReturnType<typeof useUpdates>;
  mode: Theme;
  stats: ReturnType<typeof useWritingStats>;
  onTheme: (mode: Theme) => void;
}) {
  const { model } = useConfig();
  const profile = readProfile();
  const number = new Intl.NumberFormat(locale());
  const days = stats ? number.format(stats.days) : "—";
  const characters = stats ? number.format(stats.characters) : "—";
  const weeks = stats ? number.format(stats.weeks) : "—";
  const countLabel = (formatted: string, unit: string) =>
    formatted + " " + unit + (formatted === "1" ? "" : "s");
  const compact =
    stats && stats.characters >= 10000 ? compactNumber(stats.characters) : null;
  const exactCharacters = t(
    `累计 ${characters} 字`,
    countLabel(characters, "character"),
  );
  const appearance = t("外观", "Appearance");

  return (
    <div className="meHome">
      <header className="meProfile">
        <Link
          className="meProfileAvatar"
          to="/settings?panel=profile"
          aria-label={t("编辑个人资料", "Edit profile")}
        >
          <ProfileAvatar avatar={profile.avatar} />
        </Link>
        <div className="meProfileBody">
          <div className="meProfileName">
            <b dir="auto" title={profile.nickname}>
              {profile.nickname}
            </b>
            <MedalLink stats={stats} />
          </div>
          <p>{t(`已记录 ${days} 天`, countLabel(days, "day") + " recorded")}</p>
        </div>
      </header>
      <div className="meStats">
        <Tile
          name="days"
          title={t("记录", "Entries")}
          detail={t(`累计 ${days} 天`, countLabel(days, "day"))}
        />
        <Tile
          name="words"
          title={t("字数", "Characters")}
          detail={
            compact ? (
              <details className="meExactCount">
                <summary
                  aria-label={t(
                    `累计 ${compact} 字，查看精确字数`,
                    `${compact} characters, show exact count`,
                  )}
                >
                  {t(`累计 ${compact} 字`, countLabel(compact, "character"))}
                </summary>
                <small>{exactCharacters}</small>
              </details>
            ) : (
              exactCharacters
            )
          }
        />
        <Tile
          name="weeks"
          title={t("周记", "Weekly journal")}
          detail={t(`累计 ${weeks} 篇`, countLabel(weeks, "journal"))}
          to="/review?tab=week"
        />
        <Tile
          name="trash"
          title={t("最近删除", "Recently Deleted")}
          detail={t("保留 30 天", "Kept for 30 days")}
          to="/settings?panel=trash"
        />
      </div>
      <Tile
        name="model"
        title={t("AI 模型", "AI Model")}
        detail={t("总结和整理日记", "Summarize and organize entries")}
        to="/settings?panel=model"
      >
        <span className="meTileEnd">
          <span>{model || t("未配置", "Not configured")}</span>
          <span aria-hidden="true">›</span>
        </span>
      </Tile>
      <Tile
        name="backup"
        title={t("数据与备份", "Data and backups")}
        detail={
          backup.persistence === "granted"
            ? t("已启用持久化存储", "Persistent storage enabled")
            : backup.persistence === "denied"
              ? t(
                  "未开启持久化存储，请定期备份",
                  "Storage is not persistent. Back up regularly.",
                )
              : t("请定期备份", "Back up regularly")
        }
        to="/settings?panel=backup"
      >
        <span className="meTileEnd" aria-hidden="true">
          ›
        </span>
      </Tile>
      <div className="mePreferences">
        <div className="mePreference">
          <Icon name="appearance" />
          <span className="mePreferenceName">{appearance}</span>
          <Segments
            name={appearance}
            value={mode}
            onChange={onTheme}
            options={[
              ["light", t("浅色", "Light")],
              ["dark", t("深色", "Dark")],
            ]}
          />
        </div>
        <div className="mePreference meUpdateToggle">
          <Icon name="update" />
          <span className="mePreferenceName">
            {t("自动检查更新", "Automatic update checks")}
          </span>
          <Segments
            name={t("自动检查更新", "Automatic update checks")}
            value={updates.auto ? "on" : "off"}
            onChange={(value) => updates.setAuto(value === "on")}
            options={[
              ["on", t("开启", "On")],
              ["off", t("关闭", "Off")],
            ]}
          />
        </div>
      </div>
      <div className="meAboutRow">
        <div className="mePreference">
          <Icon name="about" />
          <span className="mePreferenceName">{t("版本", "Version")}</span>
          <small>v{version}</small>
        </div>
        <CheckForUpdates updates={updates} />
      </div>
      <p className="licenseInfo">
        <span className="copyright">© 2026 lantianjialiang</span>
        <span>{t("开源许可", "License")} · MIT</span>
      </p>
    </div>
  );
}

export function MePanel({
  panel,
  backup,
}: {
  panel: Exclude<Panel, "medals" | "profile">;
  backup: BackupState;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const fromDiary = panel === "model" && location.state?.fromDiary === true;
  return (
    <div className="mePanel settingsDetail">
      {fromDiary ? (
        <button className="plain meBack" onClick={() => void navigate(-1)}>
          <ActionIcon kind="back" />
          {t("返回日记", "Back to diary")}
        </button>
      ) : (
        <Link
          className="meBack"
          to={panel === "sync" ? "/settings?panel=backup" : "/settings"}
        >
          <ActionIcon kind="back" />
          {panel === "sync"
            ? t("返回数据与备份", "Back to data and backups")
            : t("返回我", "Back to Me")}
        </Link>
      )}
      {panel === "model" && <Model />}
      {panel === "backup" && (
        <>
          <h2>{t("数据与备份", "Data and backups")}</h2>
          <Backup backup={backup} />
          <Sync backup={backup} />
        </>
      )}
      {panel === "trash" && <Trash />}
      {panel === "sync" && <Sync backup={backup} />}
    </div>
  );
}
