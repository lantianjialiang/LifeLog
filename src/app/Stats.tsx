import { bodyOf, type Page } from "../infra/db/local";
import { t } from "./language";
function compact(n: number) {
  return n < 10000 ? String(n) : Number((n / 10000).toFixed(1)) + "万";
}
export function Stats({ days, monthly }: { days: Page[]; monthly: boolean }) {
  let longest = 0,
    streak = 0,
    last = 0,
    original = 0,
    summary = 0;
  for (const page of days) {
    const time = Date.parse(page.day);
    streak = time - last === 86400000 ? streak + 1 : 1;
    longest = Math.max(longest, streak);
    last = time;
    original += Array.from(bodyOf(page)).length;
    summary += Array.from(page.summary).length;
  }
  const a = compact(original),
    b = compact(summary);
  return (
    <div className="stats">
      <section>
        <h2>
          <b>{days.length}</b>
          {t(" 天有记录 ", " days recorded ")}
        </h2>
      </section>
      <section className="wordStats">
        <b
          style={{
            fontSize:
              "min(24px," +
              174 /
                (a.length +
                  b.length +
                  2 +
                  (a.includes("万") ? 1 : 0) +
                  (b.includes("万") ? 1 : 0)) +
              "cqi)",
          }}
        >
          <span>{a}</span>
          <span>+ {b}</span>
        </b>
        {t(" 原文 + AI 字数 ", " Original + AI characters ")}
      </section>
      <section>
        <b>{longest}</b>
        {monthly
          ? t("天连续", "days in a row")
          : t("天最长连续", "days in longest streak")}
      </section>
    </div>
  );
}
