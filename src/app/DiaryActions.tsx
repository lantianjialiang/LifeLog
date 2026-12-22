import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  bodyOf,
  db,
  withBody,
  type Content,
  type Page,
} from "../infra/db/local";

export function DiaryActions({
  page,
  disabled,
  commit,
}: {
  page: Page;
  disabled: boolean;
  commit: (value: Content) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [selection, select] = useState(0);
  const history = useLiveQuery(
    () =>
      open
        ? db.history.where("day").equals(page.day).reverse().limit(3).toArray()
        : [],
    [open, page.day],
  );
  const previous = history?.[selection];
  const count = Math.max(
    0,
    Math.min(3, (page.bodyVersion ?? page.version) - 1),
  );
  return (
    <div className="records">
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{count ? "历史版本 · " + count : "日记管理"}</summary>
        {previous && history && (
          <article>
            <select
              aria-label="选择历史版本"
              value={selection}
              onChange={(e) => select(Number(e.target.value))}
            >
              {history.map((item, i) => (
                <option key={item.version} value={i}>
                  第 {item.bodyVersion ?? item.version} 版 ·{" "}
                  {new Date(item.updated).toLocaleString("zh-CN")}
                </option>
              ))}
            </select>
            <div className="prose">{bodyOf(previous) || "无正文"}</div>
            {previous.summary && <p>{previous.summary}</p>}
            <button
              disabled={disabled}
              onClick={() => {
                if (confirm("恢复当天原文和总结？当前版本会保留在历史中。"))
                  void commit(previous);
              }}
            >
              恢复此版本
            </button>
          </article>
        )}
        {bodyOf(page) && (
          <button
            disabled={disabled}
            onClick={() => {
              if (confirm("将当天日记移至历史记录？可以恢复。"))
                void commit(withBody(page, ""));
            }}
          >
            移除日记
          </button>
        )}
      </details>
    </div>
  );
}
