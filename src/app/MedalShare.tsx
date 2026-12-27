import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { medalShareImage } from "./medalShareImage";
import type { MedalId } from "./medalStats";
import { readProfile } from "./Profile";

export function MedalShare({
  id,
  name,
  rule,
  date,
  artwork,
}: {
  id: MedalId;
  name: string;
  rule: string;
  date: string;
  artwork: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const privacyId = useId();
  const [profile, setProfile] = useState<ReturnType<typeof readProfile>>();
  const [card, setCard] = useState<{ url: string; file: File }>();
  const [error, setError] = useState("");
  const earned = t("已获得", "Earned");

  useEffect(() => {
    const svg = art.current?.querySelector("svg");
    if (!profile || !svg) return;
    let cancelled = false;
    let url: string | undefined;
    void medalShareImage(svg, { ...profile, name, rule, date, earned })
      .then((blob) => {
        if (cancelled) return;
        const file = new File([blob], "LifeLog-" + id + ".png", {
          type: "image/png",
        });
        url = URL.createObjectURL(file);
        setCard({ url, file });
      })
      .catch(() => {
        if (!cancelled)
          setError(
            t(
              "无法生成图片，请关闭后重试。",
              "Could not create the image. Close and try again.",
            ),
          );
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [date, earned, id, name, profile, rule]);

  function openPreview() {
    setProfile(readProfile());
    setCard(undefined);
    setError("");
    dialog.current?.showModal();
  }

  const shareData = card ? { files: [card.file] } : undefined;
  const canShare =
    !!shareData &&
    typeof navigator.share === "function" &&
    navigator.canShare?.(shareData);

  async function share() {
    if (!shareData) return;
    try {
      setError("");
      await navigator.share(shareData);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setError(
          t(
            "系统分享未完成，可以下载图片。",
            "Sharing failed. You can download the image.",
          ),
        );
    }
  }

  return (
    <>
      <button
        ref={trigger}
        className="medalShareButton"
        type="button"
        onClick={openPreview}
      >
        <ActionIcon kind="upload" />
        {t("分享勋章", "Share medal")}
      </button>
      <dialog
        className="medalShareDialog"
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={privacyId}
        onClose={() => {
          setProfile(undefined);
          setCard(undefined);
          setError("");
          trigger.current?.focus({ preventScroll: true });
        }}
      >
        <header>
          <h2 id={titleId}>{t("分享勋章", "Share medal")}</h2>
          <form method="dialog">
            <button type="submit" aria-label={t("关闭预览", "Close preview")}>
              <ActionIcon kind="cancel" />
            </button>
          </form>
        </header>
        <div ref={art} hidden>
          {profile && artwork}
        </div>
        <div className="medalSharePreview">
          {card ? (
            <img
              src={card.url}
              alt={[profile?.nickname, name, rule, earned + " · " + date].join(
                " · ",
              )}
              width={720}
              height={880}
            />
          ) : (
            !error && (
              <p role="status">{t("正在生成图片…", "Creating image…")}</p>
            )
          )}
        </div>
        <p id={privacyId}>
          {t(
            "图片包含头像、昵称和勋章信息。日记正文不会出现在图片中。",
            "The image includes your avatar, nickname, and medal details. Journal text is private.",
          )}
        </p>
        {error && <p role="alert">{error}</p>}
        {card && (
          <div className="medalShareActions">
            <a href={card.url} download={card.file.name}>
              <ActionIcon kind="download" />
              {t("下载图片", "Download image")}
            </a>
            {canShare && (
              <button type="button" onClick={() => void share()}>
                <ActionIcon kind="upload" />
                {t("分享图片", "Share image")}
              </button>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
