import { useLiveQuery } from "dexie-react-hooks";
import { db, bodyOf, recover } from "../infra/db/local";
export function Trash() {
  const items = useLiveQuery(() =>
    db.trash.orderBy("expires").reverse().toArray(),
  );
  return (
    <section>
      <h2>最近删除</h2>
      <p>删除后保留 30 天，到期自动清除。</p>
      {items?.length ? (
        items.map((item) => (
          <div className="lineRow" key={item.id}>
            <div>
              {item.page.day} · 剩余{" "}
              {Math.ceil((item.expires - Date.now()) / 86400000)} 天
              <p>{bodyOf(item.page).slice(0, 35)}</p>
            </div>
            <button
              className="soft"
              onClick={() =>
                void recover(item.id).catch((e) => alert(e.message))
              }
            >
              恢复
            </button>
          </div>
        ))
      ) : (
        <p>暂无已删除的日记</p>
      )}
    </section>
  );
}
