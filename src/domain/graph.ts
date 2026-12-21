import { Revision } from "./schema";
type Code =
  "invalid" | "duplicate" | "vault" | "kind" | "missing" | "parent" | "cycle";
export class GraphError extends Error {
  constructor(readonly code: Code) {
    super(
      {
        invalid: "修订格式无效",
        duplicate: "修订编号重复",
        vault: "资料库不一致",
        kind: "实体类型不一致",
        missing: "缺少父修订",
        parent: "父修订属于其他实体",
        cycle: "存在循环依赖",
      }[code],
    );
  }
}
// Each import is a complete snapshot. Reject the entire set on malformed edges.
export function buildGraph(input: readonly unknown[]) {
  const nodes = new Map<string, Revision>();
  const kinds = new Map<string, string>();
  const children = new Map<string, Revision[]>();
  const pending = new Map<string, number>();
  let vault: string | undefined;
  for (const value of input) {
    const parsed = Revision.safeParse(value);
    if (!parsed.success) throw new GraphError("invalid");
    const r = parsed.data;
    vault ??= r.vaultId;
    if (vault !== r.vaultId) throw new GraphError("vault");
    if (nodes.has(r.objectId)) throw new GraphError("duplicate");
    if (kinds.has(r.entityId) && kinds.get(r.entityId) !== r.kind)
      throw new GraphError("kind");
    kinds.set(r.entityId, r.kind);
    nodes.set(r.objectId, r);
  }
  const ordered: Revision[] = [];
  const heads = new Map<string, Revision[]>();
  for (const r of nodes.values()) {
    pending.set(r.objectId, r.parents.length);
    if (!r.parents.length) ordered.push(r);
    for (const parent of r.parents) {
      const p = nodes.get(parent);
      if (!p) throw new GraphError("missing");
      if (p.entityId !== r.entityId) throw new GraphError("parent");
      const list = children.get(parent) ?? [];
      list.push(r);
      children.set(parent, list);
    }
  }
  // Iterative Kahn traversal avoids recursion on long revision histories.
  for (const r of ordered) {
    const next = children.get(r.objectId);
    if (!next) {
      const list = heads.get(r.entityId) ?? [];
      list.push(r);
      heads.set(r.entityId, list);
    }
    for (const child of next ?? []) {
      const count = pending.get(child.objectId)! - 1;
      pending.set(child.objectId, count);
      if (!count) ordered.push(child);
    }
  }
  if (ordered.length !== nodes.size) throw new GraphError("cycle");
  const visible = ordered.flatMap((r) =>
    !children.has(r.objectId) && !r.deleted && r.kind === "entry" && r.body
      ? [{ ...r, body: r.body }]
      : [],
  );
  const time = (r: (typeof visible)[number]) =>
    Date.parse(r.body.occurredAt ?? r.body.recordedAt);
  visible.sort(
    (a, b) => time(a) - time(b) || a.objectId.localeCompare(b.objectId),
  );
  return {
    ordered,
    heads,
    forDay: (day: string) => visible.filter((r) => r.body.day === day),
  };
}
