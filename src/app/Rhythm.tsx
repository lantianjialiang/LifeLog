import { t } from "./language";
import { Fragment } from "react";
import { Link } from "react-router-dom";

export type Cell = {
  key: string;
  label: string;
  title: string;
  name?: string;
  level: 0 | 1 | 2 | 3;
  to?: string;
  onClick?: () => void;
};

export function levelOf(chars: number, max: number): 0 | 1 | 2 | 3 {
  if (!chars || !max) return 0;
  return chars >= max * 0.66 ? 3 : chars >= max * 0.33 ? 2 : 1;
}

export function Rhythm({
  cells,
  caption,
  columns = 7,
  header,
  blanks = 0,
  rowLinks,
}: {
  cells: Cell[];
  caption: string;
  columns?: number;
  header?: string[];
  blanks?: number;
  rowLinks?: { label: string; title: string; to: string }[];
}) {
  const style = {
    gridTemplateColumns:
      (rowLinks ? "minmax(28px, 0.8fr) " : "") +
      `repeat(${columns}, minmax(0, 1fr))`,
  };
  return (
    <section className="rhythm">
      <p className="rhythmCaption">{caption}</p>
      <div className="rhythmGrid" style={style}>
        {header && rowLinks && (
          <span className="rhythmHead" aria-hidden="true">
            {t("周", "Wk")}
          </span>
        )}
        {header?.map((name, i) => (
          <span className="rhythmHead" key={"h" + i}>
            {name}
          </span>
        ))}
        {[...Array<null>(blanks).fill(null), ...cells].map((cell, i) => {
          const row = i % columns === 0 ? rowLinks?.[i / columns] : undefined;
          return (
            <Fragment key={cell?.key ?? "b" + i}>
              {row && (
                <Link className="rhythmWeek" to={row.to} aria-label={row.title}>
                  {row.label}
                </Link>
              )}
              {cell ? (
                <RhythmCell cell={cell} />
              ) : (
                <span className="rhythmBlank" />
              )}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

function RhythmCell({ cell }: { cell: Cell }) {
  const name = "rhythmCell l" + cell.level;
  if (cell.to)
    return (
      <Link
        className={name}
        to={cell.to}
        aria-label={cell.title}
        title={cell.name ?? cell.title}
      >
        {cell.label}
      </Link>
    );
  if (cell.onClick)
    return (
      <button
        className={name}
        onClick={cell.onClick}
        aria-label={cell.title}
        title={cell.name ?? cell.title}
      >
        {cell.label}
      </button>
    );
  return (
    <span className={name} title={cell.name ?? cell.title}>
      {cell.label}
    </span>
  );
}
