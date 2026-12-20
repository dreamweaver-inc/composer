import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { msg, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";

const FOLDER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg({ context: "project folder status, read after its name" })`, needs you`,
  failed: msg({ context: "project folder status, read after its name" })`, failed`,
  unread: msg({ context: "project folder status, read after its name" })`, done`,
  working: msg({ context: "project folder status, read after its name" })`, working`,
} as const;

export function AttentionDot({ kind }: { kind: "attention" | "failed" }) {
  return (
    <span
      aria-hidden
      data-attention={kind}
      className={cn(
        "pointer-events-none flex size-3.5 shrink-0 items-center justify-center rounded-full",
        kind === "attention" ? "bg-warning/15" : "bg-error/15",
      )}
    >
      <span
        className={cn("size-2 rounded-full forced-colors:bg-current", FOLDER_DOT_CLASS_NAME[kind])}
      />
    </span>
  );
}

export function HiddenThreadDot({
  threads,
  attentionOnly = false,
}: {
  threads: readonly EnvironmentThreadShell[];
  attentionOnly?: boolean;
}) {
  const m = useMessages();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const dot = resolveSidebarFolderDot(
    threads.map((thread) => ({
      ...thread,
      lastVisitedAt: resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
      ),
    })),
  );
  const urgent = dot === "attention" || dot === "failed";
  if (!dot || (attentionOnly && !urgent)) return null;
  return (
    <>
      {attentionOnly && urgent ? (
        <AttentionDot kind={dot} />
      ) : (
        <span className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])} />
      )}
      <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
    </>
  );
}
