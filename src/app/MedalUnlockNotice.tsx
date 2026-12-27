import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ActionIcon } from "./ActionIcon";
import { Art, description, wall } from "./Medals";
import { t } from "./language";
import { medalIds, type MedalId, type Milestone } from "./medalStats";
import "./medal-unlock.css";

const storageKey = "lifelog-medal-notices";

function storedMedals() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (Array.isArray(saved))
      return medalIds.filter((id) => saved.includes(id));
  } catch {
    // The current app session can still track new medals in memory.
  }
  return null;
}

export function MedalUnlockNotice({ medals }: { medals?: Milestone[] }) {
  const knownHere = useRef<MedalId[] | null>(null);
  const [pending, setPending] = useState<MedalId[]>([]);
  useEffect(() => {
    if (!medals) return;
    let disposed = false;
    const earned = medals.filter((medal) => medal.day).map((medal) => medal.id);
    function check() {
      if (disposed || document.hidden) return;
      const stored = storedMedals();
      const known = new Set([...(stored ?? []), ...(knownHere.current ?? [])]);
      const added = earned.filter((id) => !known.has(id));
      if (added.length || (stored === null && knownHere.current === null)) {
        for (const id of added) known.add(id);
        try {
          localStorage.setItem(storageKey, JSON.stringify([...known]));
        } catch {
          // Keep this session's baseline even when browser storage is unavailable.
        }
      }
      if ((stored !== null || knownHere.current !== null) && added.length)
        setPending((current) => [...new Set([...current, ...added])]);
      knownHere.current = [...known];
    }
    function checkVisible() {
      if (document.hidden) return;
      // Serialize reads and writes when multiple app windows see the same save.
      if (navigator.locks)
        void navigator.locks.request(storageKey, check).catch(check);
      else check();
    }
    checkVisible();
    document.addEventListener("visibilitychange", checkVisible);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", checkVisible);
    };
  }, [medals]);

  const unlocked = medals?.filter((m) => m.day && pending.includes(m.id)) ?? [];
  const first = unlocked[0];
  if (!first) return null;
  const count = unlocked.length;
  const copy = description(first.id);
  const dismiss = () => setPending([]);
  return (
    <div className="medalUnlockNotice">
      <Art m={first} />
      <div className="medalUnlockText">
        <b>
          {count === 1
            ? t("获得新勋章", "New medal earned")
            : t(`获得 ${count} 枚新勋章`, `${count} new medals earned`)}
        </b>
        <p>
          {count === 1
            ? copy.name
            : t(copy.name + "等", copy.name + " and more")}
        </p>
        <Link
          to={count === 1 ? wall + "&id=" + first.id : wall}
          onClick={dismiss}
        >
          {t("查看勋章", "View medals")}
        </Link>
      </div>
      <button
        type="button"
        className="medalUnlockClose"
        aria-label={t("关闭勋章提醒", "Dismiss medal notice")}
        onClick={dismiss}
      >
        <ActionIcon kind="cancel" />
      </button>
    </div>
  );
}
