import { t } from "./language";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { literal, searchPages, type Hit } from "../infra/db/search";

export function SearchResults({ query }: { query: string }) {
  const [result, setResult] = useState<{ hits: Hit[]; days: number }>();
  const [status, setStatus] = useState<"loading" | "done" | "error">("loading");
  const [limit, more] = useState(30);
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      searchPages(query, ctrl.signal)
        .then((found) => {
          if (ctrl.signal.aborted) return;
          setResult(found);
          setStatus("done");
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setStatus("error");
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  const pattern = literal(query);
  const split = new RegExp("(" + pattern.source + ")", pattern.flags);
  function highlight(value: string) {
    return value
      .split(split)
      .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
  }
  const hits = result?.hits ?? [];
  return (
    <section className="searchResults">
      {status === "loading" && (
        <p role="status">{t(" 正在搜索… ", " Searching… ")}</p>
      )}
      {status === "error" && (
        <p role="alert">
          {t(
            " 搜索失败，请重新输入关键词。 ",
            " Search failed. Try entering the query again. ",
          )}
        </p>
      )}
      {status === "done" &&
        (hits.length ? (
          <>
            <p className="searchSummary" role="status">
              {t(" 命中 ", " Found ")}
              {result!.days}
              {t(" 天 · ", " days · ")}
              {hits.length}
              {t(" 条结果 ", " results ")}
            </p>
            {hits.slice(0, limit).map((hit, i) => (
              <Link
                key={hit.day + "-" + hit.source + "-" + i}
                className="row"
                to={
                  "/today?day=" +
                  hit.day +
                  (hit.source === "AI 总结" ? "&summary=1" : "")
                }
                state={
                  hit.source === "AI 总结" ? { fromSearch: true } : undefined
                }
              >
                <b>{highlight(hit.day)}</b>
                <small>
                  {hit.source === "日期"
                    ? t("日期", "Date")
                    : hit.source === "原文"
                      ? t("原文", "Entry")
                      : hit.source === "草稿"
                        ? t("草稿", "Draft")
                        : t("AI 总结", "AI summary")}
                </small>
                {hit.snippet && <p>{highlight(hit.snippet)}</p>}
              </Link>
            ))}
            {limit < hits.length && (
              <button onClick={() => more(limit + 30)}>
                {t(
                  `显示更多（还有 ${hits.length - limit} 条）`,
                  `Show more (${hits.length - limit} remaining)`,
                )}
              </button>
            )}
          </>
        ) : (
          <p>{t(" 没有找到日记。 ", " No entries found. ")}</p>
        ))}
    </section>
  );
}
