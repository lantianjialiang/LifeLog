import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import { useLiveQuery } from "dexie-react-hooks";
import { db, bodyOf, recover } from "../infra/db/local";
export function Trash() {
  const items = useLiveQuery(() =>
    db.trash.orderBy("expires").reverse().toArray(),
  );
  return (
    <section className="trashPanel">
      <h2>{t(" 最近删除 ", " Recently Deleted ")}</h2>
      <p>
        {t(
          " 删除后保留 30 天，到期自动清除。 ",
          " Deleted entries are kept for 30 days. ",
        )}
      </p>
      {items?.length ? (
        <ul className="trashList">
          {items.map((item) => (
            <li key={item.id}>
              <div className="trashEntry">
                <time dateTime={item.page.day}>{item.page.day}</time>
                <small>
                  {t("剩余 ", "Remaining ")}
                  {Math.ceil((item.expires - Date.now()) / 86400000)}
                  {t(" 天 ", " days ")}
                </small>
                <p>{bodyOf(item.page).slice(0, 35)}</p>
              </div>
              <button
                className="soft"
                onClick={() =>
                  void recover(item.id).catch((e) => alert(e.message))
                }
              >
                <ActionIcon kind="restore" />
                {t(" 恢复 ", " Restore ")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="trashEmpty" role="status">
          {items
            ? t(" 暂无已删除的日记 ", " No deleted entries ")
            : t("正在读取…", "Loading…")}
        </p>
      )}
    </section>
  );
}
