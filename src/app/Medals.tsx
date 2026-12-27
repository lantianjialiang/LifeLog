import { useLayoutEffect, useRef } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../infra/db/local";
import {
  writingStats,
  medalIds,
  type MedalId,
  type Milestone,
} from "./medalStats";
import { t, locale } from "./language";
import { MedalArt } from "./MedalArt";
import { ActionIcon } from "./ActionIcon";
import { MedalShare } from "./MedalShare";
import "./medals.css";

export const wall = "/settings?panel=medals";
export function useWritingStats() {
  return useLiveQuery(async () => {
    try {
      return await db.transaction("r", [db.pages, db.weeks], async () =>
        writingStats(await db.pages.toArray(), await db.weeks.toArray()),
      );
    } catch {
      return undefined;
    }
  });
}
export function description(id: MedalId) {
  const copy: Record<MedalId, [string, string, string, string]> = {
    days30: [
      "月满手记",
      "Thirty days logged",
      "累计记录 30 天",
      "Write on 30 different days",
    ],
    days100: [
      "百日拾光",
      "A hundred days",
      "累计记录 100 天",
      "Write on 100 different days",
    ],
    days365: [
      "四季留痕",
      "Four seasons",
      "累计记录 365 天",
      "Write on 365 different days",
    ],
    days1000: [
      "千日长卷",
      "A thousand days",
      "累计记录 1,000 天",
      "Write on 1,000 different days",
    ],
    run100: [
      "百日不辍",
      "Steady hand",
      "连续记录 100 天",
      "Write for 100 consecutive days",
    ],
    run365: [
      "日日有记",
      "A year unbroken",
      "连续记录 365 天",
      "Write for 365 consecutive days",
    ],
    chars10k: [
      "万字成章",
      "First chapter",
      "原文累计 1 万字",
      "Write 10,000 characters in total",
    ],
    chars100k: [
      "十万字书",
      "Book length",
      "原文累计 10 万字",
      "Write 100,000 characters in total",
    ],
    chars1m: [
      "百万字典藏",
      "A million letters",
      "原文累计 100 万字",
      "Write 1,000,000 characters in total",
    ],
    weeks12: [
      "一季周记",
      "One season",
      "累计写下 12 篇周记",
      "Write 12 weekly journals",
    ],
    weeks52: [
      "岁末回望",
      "A year in weeks",
      "累计写下 52 篇周记",
      "Write 52 weekly journals",
    ],
    weeks100: [
      "百周回响",
      "A hundred weeks",
      "累计写下 100 篇周记",
      "Write 100 weekly journals",
    ],
    first: ["初见", "First page", "写下第一篇日记", "Write your first entry"],
    short: [
      "短句也珍贵",
      "A few words",
      "写一篇不超过 30 字的日记",
      "Write an entry of 30 characters or fewer",
    ],
    three: [
      "三日之约",
      "Three days",
      "累计记录 3 天",
      "Write on 3 different days",
    ],
    weekly: [
      "周更作者",
      "Weekly writer",
      "写下第一篇周记",
      "Write your first weekly journal",
    ],
    seven: [
      "七日之约",
      "Seven days",
      "连续记录 7 天",
      "Write for 7 consecutive days",
    ],
    thirty: [
      "岁月长河",
      "Thirty-day streak",
      "连续记录 30 天",
      "Write for 30 consecutive days",
    ],
    long: ["长篇", "Long form", "单日 500 字", "Write 500 characters in a day"],
    early: [
      "早起写",
      "Early bird",
      "早上 7 点前首次记录",
      "Start an entry before 7 am",
    ],
    night: [
      "夜航",
      "Night owl",
      "夜间 23 点后首次记录",
      "Start an entry at or after 11 pm",
    ],
    five: [
      "整理成稿",
      "Five drafts",
      "完成 5 篇有效整理稿",
      "Complete 5 up-to-date daily drafts",
    ],
    ten: [
      "十篇沉淀",
      "Ten drafts",
      "完成 10 篇有效整理稿",
      "Complete 10 up-to-date daily drafts",
    ],
    tags: [
      "标签收藏家",
      "Tag collector",
      "有效整理稿中累计 10 个不同标签",
      "Collect 10 distinct tags in up-to-date drafts",
    ],
  };
  const [zh, en, rule, english] = copy[id];
  return { name: t(zh, en), rule: t(rule, english) };
}
function dayMetric(id: MedalId) {
  if (id === "seven" || id === "thirty" || id.startsWith("run"))
    return t("最长连续", "Longest streak");
  if (id.startsWith("days") || id === "three") return t("累计", "Total");
}

function progress(m: Milestone) {
  const metric = dayMetric(m.id);
  if (m.day) {
    const earned = t("已获得", "Earned");
    return metric ? metric + " · " + earned : earned;
  }
  if (m.goal === 1)
    return (
      {
        short: t("30 字以内", "≤30 characters"),
        early: t("7 点前记录", "Before 7 am"),
        night: t("23 点后记录", "From 11 pm"),
        first: t("记录 1 天", "Write once"),
        weekly: t("写 1 篇周记", "Write a journal"),
      } as Partial<Record<MedalId, string>>
    )[m.id];
  if (m.id.startsWith("chars"))
    return Math.floor((100 * m.progress) / m.goal) + "%";
  if (m.id.startsWith("weeks"))
    return m.progress + "/" + m.goal + t(" 篇", " journals");
  return (
    (metric ? metric + " " : "") +
    m.progress +
    "/" +
    m.goal +
    " " +
    (m.id === "tags"
      ? t("个", "tags")
      : m.id === "long"
        ? t("字", "chars")
        : m.id === "five" || m.id === "ten"
          ? t("篇", "drafts")
          : t("天", "days"))
  );
}
export function Art({ m }: { m: Milestone }) {
  return (
    <span className="medalArt" aria-hidden="true">
      <MedalArt
        index={medalIds.indexOf(m.id)}
        year={m.day ? Number(m.day.slice(0, 4)) : new Date().getFullYear()}
        locked={!m.day}
      />
    </span>
  );
}
export function MedalLink({
  stats,
}: {
  stats: ReturnType<typeof useWritingStats>;
}) {
  const earned = stats?.medals.filter((m) => m.day) ?? [];
  return (
    <Link
      className="medalLink"
      to={wall}
      aria-label={t("我的勋章", "My medals") + " · " + earned.length}
    >
      <span>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path
            fill="currentColor"
            d="M12 1 15.3 8 23 9 17.4 14.5 18.7 22 12 18.4 5.3 22 6.6 14.5 1 9 8.7 8Z"
          />
        </svg>
        {stats ? earned.length : "—"}
      </span>
    </Link>
  );
}
export function Medals({
  stats,
}: {
  stats: ReturnType<typeof useWritingStats>;
}) {
  const [params] = useSearchParams();
  const id = params.get("id");
  const { state } = useLocation();
  const active = stats?.medals.find((m) => m.id === id);
  const ready = !!stats;
  const root = useRef<HTMLDivElement>(null);
  const savedPosition = useRef({ top: 0, link: "" });
  useLayoutEffect(() => {
    if (!ready) return;
    const position = savedPosition.current;
    root.current?.closest("main")?.scrollTo(0, id ? 0 : position.top);
    const target =
      !id && position.link
        ? root.current?.querySelector<HTMLElement>(
            'a[data-medal="' + position.link + '"]',
          )
        : root.current?.querySelector("h1");
    target?.focus({ preventScroll: true });
  }, [id, ready]);
  if (!stats)
    return <p role="status">{t("正在读取勋章…", "Loading medals…")}</p>;
  const count = stats.medals.filter((m) => m.day).length;
  const copy = active && description(active.id);
  const earnedDate = active?.day
    ? new Date(active.day).toLocaleDateString(locale(), {
        timeZone: "UTC",
        dateStyle: "long",
      })
    : undefined;
  return (
    <div className="medalRoom" ref={root}>
      <Link
        className="medalBack"
        to={active ? wall : "/settings"}
        replace={!!active}
        onClick={(e) => {
          if (
            active &&
            state?.fromWall &&
            !e.metaKey &&
            !e.ctrlKey &&
            !e.shiftKey &&
            !e.altKey
          ) {
            e.preventDefault();
            window.history.back();
          }
        }}
      >
        <ActionIcon kind="back" />
        {active ? t("返回", "Back") : t("我", "Me")}
      </Link>
      {active && copy ? (
        <article
          className="medalDetail"
          data-earned={!!earnedDate}
          aria-labelledby="medal-title"
        >
          <div className="medalDetailArt">
            <Art m={active} />
          </div>
          <div className="medalDetailText">
            <h1 id="medal-title" tabIndex={-1}>
              {copy.name}
            </h1>
            <p>{copy.rule}</p>
            {earnedDate ? (
              <small>
                {t("已获得 · ", "Earned · ")}
                {active.id === "weekly" || active.id.startsWith("weeks")
                  ? t("周记起始日 ", "Week of ")
                  : t("记录日期 ", "Entry date ")}
                <time dateTime={active.day}>{earnedDate}</time>
              </small>
            ) : (
              <>
                <small>
                  {t("未获得", "Locked")} ·{" "}
                  {active.id.startsWith("chars")
                    ? active.progress.toLocaleString(locale()) +
                      " / " +
                      active.goal.toLocaleString(locale()) +
                      t(" 字", " chars")
                    : progress(active)}
                </small>
                {active.goal > 1 && (
                  <progress
                    aria-label={t("解锁进度", "Progress")}
                    value={active.progress}
                    max={active.goal}
                  />
                )}
              </>
            )}
          </div>
          {earnedDate && (
            <MedalShare
              key={active.id}
              id={active.id}
              name={copy.name}
              rule={copy.rule}
              date={earnedDate}
              artwork={<Art m={active} />}
            />
          )}
        </article>
      ) : (
        <>
          <div className="medalHeading">
            <div>
              <h1 tabIndex={-1}>{t("我的勋章", "My medals")}</h1>
              <p>{t("记录我的写作时刻", "Moments in writing")}</p>
            </div>
            <span>{count}</span>
          </div>
          <div className="medalGrid">
            {stats.medals.map((m) => (
              <Link
                key={m.id}
                state={{ fromWall: true }}
                data-medal={m.id}
                onClick={(e) => {
                  savedPosition.current = {
                    top: e.currentTarget.closest("main")?.scrollTop ?? 0,
                    link: m.id,
                  };
                }}
                to={wall + "&id=" + m.id}
              >
                <Art m={m} />
                <b>{description(m.id).name}</b>
                <small>{progress(m)}</small>
              </Link>
            ))}
          </div>
          <div className="medalNote">
            <p>
              {t(
                "勋章按当前日记和周记计算。",
                "Based on current entries and journals.",
              )}
            </p>
            <p>
              {t(
                "早起和夜航以本机时区的首次记录时间为准。",
                "Writing times use your local time zone.",
              )}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
