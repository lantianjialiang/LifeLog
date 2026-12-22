import { useState } from "react";
import type { Page } from "../infra/db/local";
import { range } from "../domain/dates";
export function Month({ days, today }: { days: Page[]; today: string }) {
  const [month, set] = useState(today.slice(0, 7));
  const selected = days.filter((p) => p.day.startsWith(month));
  const counts = new Map<string, number>();
  for (const p of selected) {
    if (p.stale) continue;
    const tags = new Set<string>();
    const list = p.summary.match(/(?:^|\n)[#*\s-]*标签[*：:\s]*([^\n]+)/)?.[1];
    if (list)
      for (const tag of list.split(/[\s#，、,；;*]+/))
        if (tag && tag.length < 21) tags.add(tag);
    for (const line of p.summary.split("\n")) {
      for (const match of line.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu))
        tags.add(match[1]!);
    }
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const tags = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6);
  return (
    <section className="month">
      <input
        aria-label="回顾月份"
        type="month"
        value={month}
        onChange={(e) => {
          if (/^\d{4}-(0[1-9]|1[012])$/.test(e.target.value))
            set(e.target.value);
        }}
      />
      <h2>
        <b>{selected.length}</b> 天有记录
      </h2>
      <div className="track" aria-hidden>
        {Array.from(
          { length: Number(range(month + "-01", "month").to.slice(-2)) },
          (_, i) => (
            <i
              key={i}
              className={
                selected.some((p) => Number(p.day.slice(-2)) === i + 1)
                  ? "filled"
                  : ""
              }
            />
          ),
        )}
      </div>
      {tags.length > 0 && (
        <div className="bar">
          {tags.map(([tag]) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      )}
    </section>
  );
}
