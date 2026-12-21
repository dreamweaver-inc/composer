import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { msg, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import {
  hasUnreadSidebarTurn,
  resolveSidebarFolderDot,
  resolveThreadLastVisitedAt,
} from "../Sidebar.logic";

const FOLDER_DOT_CLASS_NAME = {
  failed: "bg-error",
  attention: "bg-warning",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg({ context: "project folder status, read after its name" })`, needs you`,
  failed: msg({ context: "project folder status, read after its name" })`, failed`,
  unread: msg({ context: "project folder status, read after its name" })`, done`,
  working: msg({ context: "project folder status, read after its name" })`, working`,
} as const;

export function UnreadTurnMark() {
  return (
    <span
      aria-hidden
      data-attention="unread"
      className="pointer-events-none absolute end-0 top-1/2 z-10 h-5 w-[3px] -translate-y-1/2 rounded-full bg-white light:bg-black forced-colors:bg-current"
    />
  );
}

export function FailureDot() {
  return (
    <span
      aria-hidden
      data-attention="failed"
      className="pointer-events-none flex size-3.5 shrink-0 items-center justify-center rounded-full bg-error/15"
    >
      <span className="size-2 rounded-full bg-error forced-colors:bg-current" />
    </span>
  );
}

export function HiddenThreadDot({
  threads,
  compact = false,
}: {
  threads: readonly EnvironmentThreadShell[];
  compact?: boolean;
}) {
  const m = useMessages();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const rows = threads.map((thread) => ({
    ...thread,
    lastVisitedAt: resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
    ),
  }));
  const dot = rows.some((row) => hasUnreadSidebarTurn(row, row.lastVisitedAt))
    ? "unread"
    : resolveSidebarFolderDot(rows);
  if (!dot || (compact && dot !== "unread" && dot !== "failed")) return null;
  return (
    <>
      {dot === "unread" ? (
        <UnreadTurnMark />
      ) : compact && dot === "failed" ? (
        <FailureDot />
      ) : (
        <span className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])} />
      )}
      <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
    </>
  );
}
