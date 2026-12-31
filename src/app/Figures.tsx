import "./review-look.css";
import { Link } from "react-router-dom";
import { bodyOf, type Page } from "../infra/db/local";

type Row = {
  key: string;
  text: string;
  hint?: string;
  to?: string;
};

export function chars(page: Page) {
  return Array.from(bodyOf(page)).length;
}

export function Next({
  title,
  rows,
  collapsed,
}: {
  title: string;
  rows: Row[];
  collapsed?: boolean;
}) {
  if (!rows.length) return null;
  const links = rows.map((row) => (
    <Link className="lineRow" key={row.key} to={row.to ?? "/today"}>
      {row.text}
      <span>{row.hint}</span>
    </Link>
  ));
  return collapsed ? (
    <details className="next">
      <summary>{title}</summary>
      {links}
    </details>
  ) : (
    <section className="next">
      <h3>{title}</h3>
      {links}
    </section>
  );
}
