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
}: {
  cells: Cell[];
  caption: string;
  columns?: number;
  header?: string[];
  blanks?: number;
}) {
  const style = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };
  return (
    <section className="rhythm">
      <p className="rhythmCaption">{caption}</p>
      <div className="rhythmGrid" style={style}>
        {header?.map((name, i) => (
          <span className="rhythmHead" key={"h" + i}>
            {name}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span className="rhythmBlank" key={"b" + i} />
        ))}
        {cells.map((cell) => {
          const name = "rhythmCell l" + cell.level;
          if (cell.to)
            return (
              <Link
                key={cell.key}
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
                key={cell.key}
                className={name}
                onClick={cell.onClick}
                aria-label={cell.title}
                title={cell.name ?? cell.title}
              >
                {cell.label}
              </button>
            );
          return (
            <span
              key={cell.key}
              className={name}
              title={cell.name ?? cell.title}
            >
              {cell.label}
            </span>
          );
        })}
      </div>
    </section>
  );
}
