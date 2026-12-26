import { useState, type Ref, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";

const key = "lifelog-profile";
const nicknameLimit = 32;
const defaultNickname = "LifeLog";
const defaultAvatar = "./icon-192.png";

function validNickname(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    Array.from(value.trim()).length <= nicknameLimit
  );
}

export function readProfile(): { nickname: string; avatar: string | null } {
  let nickname = defaultNickname;
  try {
    const legacy = localStorage.getItem("lifelog-nickname");
    if (validNickname(legacy)) nickname = legacy.trim();
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return {
      nickname: validNickname(saved?.nickname)
        ? saved.nickname.trim()
        : nickname,
      avatar:
        typeof saved?.avatar === "string" &&
        /^data:image\/(webp|png|jpeg);base64,/.test(saved.avatar)
          ? saved.avatar
          : null,
    };
  } catch {
    return { nickname, avatar: null };
  }
}

export function saveProfile(profile: ReturnType<typeof readProfile>) {
  localStorage.setItem(
    key,
    JSON.stringify({ ...profile, nickname: profile.nickname.trim() }),
  );
}
export function ProfileAvatar({
  avatar,
  alt = "",
}: {
  avatar: string | null;
  alt?: string;
}) {
  return (
    <img
      className="profileAvatar"
      src={avatar ?? defaultAvatar}
      alt={alt}
      width="64"
      height="64"
    />
  );
}

async function cropAvatar(file: File) {
  if (
    (file.type && !file.type.startsWith("image/")) ||
    file.type === "image/svg+xml" ||
    file.size > 20 * 1024 * 1024
  )
    throw new Error("Unsupported image");

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const crop = Math.min(width, height);
    if (!crop) throw new Error("Empty image");

    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(256, crop);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(
      image,
      (width - crop) / 2,
      (height - crop) / 2,
      crop,
      crop,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return canvas.toDataURL("image/webp", 0.84);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function EditProfile({
  titleRef,
}: {
  titleRef: Ref<HTMLHeadingElement>;
}) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(readProfile);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [storageError, setStorageError] = useState(false);

  async function chooseAvatar(file: File) {
    setBusy(true);
    setAvatarError(false);
    try {
      const avatar = await cropAvatar(file);
      setProfile((previous) => ({ ...previous, avatar }));
    } catch {
      setAvatarError(true);
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!validNickname(profile.nickname)) {
      setInvalid(true);
      return;
    }
    try {
      saveProfile(profile);
      void navigate("/settings", { replace: true });
    } catch {
      setStorageError(true);
    }
  }

  return (
    <div className="mePanel profilePanel">
      <header className="profileHeader">
        <Link
          className="meBack"
          to="/settings"
          replace
          aria-label={t("返回我", "Back to Me")}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 4-8 8 8 8" />
          </svg>
        </Link>
        <h1 tabIndex={-1} ref={titleRef}>
          {t("编辑个人资料", "Edit profile")}
        </h1>
      </header>
      <form className="profileEditor" onSubmit={save}>
        <div className="profileEditRow">
          <label htmlFor="profile-avatar">{t("头像", "Avatar")}</label>
          <label
            className="profileAvatarPicker"
            title={t("选择头像", "Choose avatar")}
          >
            <ProfileAvatar
              avatar={profile.avatar}
              alt={t("头像预览", "Avatar preview")}
            />
            <input
              id="profile-avatar"
              type="file"
              accept="image/*"
              disabled={busy}
              aria-label={t("头像", "Avatar")}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void chooseAvatar(file);
              }}
            />
          </label>
          {profile.avatar && (
            <button
              className="soft profileReset"
              type="button"
              disabled={busy}
              onClick={() => {
                setAvatarError(false);
                setProfile((previous) => ({ ...previous, avatar: null }));
              }}
            >
              {t("恢复默认头像", "Restore default avatar")}
            </button>
          )}
          {busy && (
            <p className="profileRowMessage" role="status">
              {t("正在处理头像…", "Processing avatar…")}
            </p>
          )}
          {avatarError && (
            <p className="profileRowMessage" role="alert">
              {t(
                "无法打开图片，请选择可预览且不超过 20 MB 的图片。",
                "Could not open the image. Choose a supported image up to 20 MB.",
              )}
            </p>
          )}
        </div>
        <div className="profileEditRow">
          <label htmlFor="profile-nickname">{t("昵称", "Nickname")}</label>
          <input
            id="profile-nickname"
            autoComplete="off"
            dir="auto"
            value={profile.nickname}
            maxLength={nicknameLimit * 2}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "profile-nickname-error" : undefined}
            onChange={(event) => {
              const nickname = event.target.value;
              setInvalid(false);
              setProfile((previous) => ({ ...previous, nickname }));
            }}
          />
          {invalid && (
            <p
              className="profileRowMessage"
              id="profile-nickname-error"
              role="alert"
            >
              {t(
                `请输入 1 到 ${nicknameLimit} 个字符。`,
                `Enter a nickname of 1 to ${nicknameLimit} characters.`,
              )}
            </p>
          )}
        </div>
        {storageError && (
          <p role="alert">
            {t(
              "无法保存个人资料，请检查浏览器存储权限。",
              "Could not save the profile. Check browser storage permissions.",
            )}
          </p>
        )}
        <div className="profileActions">
          <Link className="btn" to="/settings" replace>
            {t("取消", "Cancel")}
          </Link>
          <button className="primary actionFill" type="submit" disabled={busy}>
            <ActionIcon kind="save" />
            {t("保存", "Save")}
          </button>
        </div>
      </form>
    </div>
  );
}
