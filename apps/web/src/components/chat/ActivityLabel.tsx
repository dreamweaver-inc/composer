import type { ReactNode } from "react";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";

export function ActivityLabel({ children }: { children: ReactNode }) {
  return (
    <span
      ref={observeVisibleAnimation}
      data-activity-label=""
      className="live-tool-shine block w-fit min-w-0 max-w-full truncate"
    >
      {children}
    </span>
  );
}
