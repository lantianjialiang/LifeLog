import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { db, bodyOf } from "../infra/db/local";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import "./memories.css";

export function Memories({ today }: { today: string }) {
  const [open, setOpen] = useState<"anniversary" | "random">();
  const [random, setRandom] = useState<string>();
  const days = useLiveQuery(
    async () => {
      const earlier = db.pages.where("day").below(today);
      const [pages, photoDays] = await Promise.all([
        earlier
          .filter((page) => !!(page.entries.length || page.summary))
          .toArray(),
        db.photos.where("day").below(today).uniqueKeys(),
      ]);
      const byDate = new Map<string, string>();
      for (const day of photoDays)
        byDate.set(String(day), t("有照片", "Photos"));
      for (const page of pages)
        byDate.set(page.day, bodyOf(page) || page.summary);
      return [...byDate].sort(([a], [b]) => b.localeCompare(a));
    },
    [today],
    [],
  );
  const anniversaries = days.filter(([day]) => day.slice(5) === today.slice(5));
  const randomDay = days.find(([day]) => day === random) ?? days[0];
  function pick() {
    const choices =
      open === "random" ? days.filter(([day]) => day !== randomDay?.[0]) : days;
    setRandom(
      choices[Math.floor(Math.random() * choices.length)]?.[0] ?? days[0]?.[0],
    );
  }
  function entry([day, text]: [string, string]) {
    return (
      <Link
        className="memoryEntry"
        key={day}
        to={"/today?day=" + day + "&memory=1"}
      >
        <time dateTime={day}>{day}</time>
        <span>{text}</span>
      </Link>
    );
  }
  const rows = [
    {
      id: "anniversary",
      icon: "calendar",
      title: t("那年今日", "On this day"),
      description: t("看看过去的今天。", "Revisit this date in past years."),
    },
    {
      id: "random",
      icon: "shuffle",
      title: t("随机回忆", "Random memory"),
      description: t("与过去的自己偶遇。", "Rediscover a past entry."),
    },
  ] as const;
  return (
    <div className="memoryDiscovery">
      <h2>{t("记忆发现", "Discover memories")}</h2>
      <section className="memoryList">
        {rows.map(({ id, icon, title, description }) => (
          <div className="memoryItem" key={id}>
            <button
              className="memoryRow"
              type="button"
              aria-expanded={open === id}
              onClick={() => {
                if (id === "random" && open !== id) pick();
                setOpen(open === id ? undefined : id);
              }}
            >
              <ActionIcon kind={icon} />
              <span>
                <b>{title}</b>
                <small>{description}</small>
              </span>
              <span aria-hidden="true">›</span>
            </button>
            {open === id && (
              <div className="memoryContent">
                {id === "anniversary" &&
                  (anniversaries.length ? (
                    anniversaries.map(entry)
                  ) : (
                    <p>
                      {t(
                        "往年的今天还没有记录。",
                        "No entries for this date in past years.",
                      )}
                    </p>
                  ))}
                {id === "random" &&
                  (randomDay ? (
                    <>
                      {entry(randomDay)}
                      {days.length > 1 && (
                        <button type="button" className="soft" onClick={pick}>
                          {t("换一条回忆", "Another memory")}
                        </button>
                      )}
                    </>
                  ) : (
                    <p>
                      {t("还没有可回顾的历史记录。", "No past entries yet.")}
                    </p>
                  ))}
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
