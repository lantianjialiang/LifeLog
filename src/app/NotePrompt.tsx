import type { ReactNode } from "react";
import { ActionIcon } from "./ActionIcon";

/**
 * 回顾页里统一的写记卡片：标题、写记按钮、状态行、正文和工具行。
 * 周记、月记、年记和全部总结共用这一份样式。
 */
export function NotePrompt({
  title,
  writeLabel,
  onWrite,
  ready,
  empty,
  children,
}: {
  title: string;
  writeLabel: string;
  onWrite: () => void;
  ready?: string;
  empty?: string;
  children?: ReactNode;
}) {
  return (
    <section className="summaryBlock noteCard">
      <header>
        <h2>{title}</h2>
        <button className="writeNote" onClick={onWrite}>
          <ActionIcon kind="edit" />
          {writeLabel}
        </button>
      </header>
      {ready && <p className="ready">{ready}</p>}
      {empty && <p className="noteExcerpt empty">{empty}</p>}
      {children && <div className="noteTools">{children}</div>}
    </section>
  );
}
