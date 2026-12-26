import type { ReactNode } from "react";
import { t } from "./language";

export function EntryMenu({ children }: { children: ReactNode }) {
  return (
    <details
      className="more"
      onKeyDown={(e) => {
        if (e.key === "Escape" && e.currentTarget.open) {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label={t("更多", "More")}>
        <svg
          width="22"
          height="22"
          viewBox="0 0 22 22"
          fill="currentColor"
          aria-hidden="true"
        >
          {[3, 11, 19].map((x) => (
            <circle key={x} cx={x} cy="11" r="1.7" />
          ))}
        </svg>
      </summary>
      <div
        onClick={(e) => {
          if ((e.target as Element).closest("button"))
            e.currentTarget.closest("details")!.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}
