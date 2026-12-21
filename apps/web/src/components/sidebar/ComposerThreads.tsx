import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  threadIssueKeyOf,
  threadIssueKeysEqual,
  type ScopedThreadRef,
  type ThreadIssueLink,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { useRightPanelStore } from "../../rightPanelStore";
import { environmentPresentations } from "../../state/presentation";
import { ThreadLinkedIssueBadgeControl } from "../ThreadStatusIndicators";
import { HiddenThreadDot } from "./SidebarStatusDot";

const modes = Schema.Literals(["repeats", "recent", "issue"]);
const collapsedIds = Schema.Array(Schema.String);
const none: readonly string[] = [];

function useListMode() {
  return useLocalStorage("composer:thread-list", "repeats", modes);
}

export function ComposerListOptions({ onSelect }: { onSelect: () => void }) {
  const gt = useGT();
  const [mode, choose] = useListMode();
  return (
    <div role="group" aria-label={gt`Thread list`} className="border-b border-border p-1">
      {(
        [
          ["repeats", gt`Group repeats`],
          ["recent", gt`Recent`],
          ["issue", gt`By issue`],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === mode}
          className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-sm font-normal hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground"
          onClick={() => {
            choose(value);
            onSelect();
          }}
        >
          {label}
          {value === mode ? <CheckIcon aria-hidden className="size-3.5" /> : null}
        </button>
      ))}
    </div>
  );
}

type Thread = EnvironmentThreadShell;
type Group = {
  id: string;
  issue: ThreadIssueLink | null;
  members: Thread[];
  collapsed: boolean;
};

function linearIssues(thread: Thread) {
  return thread.issues?.filter((link) => link.tracker === "linear") ?? [];
}

// Keep manual groups intact. A thread with several tickets appears once, under its most
// shared ticket. Link order breaks ties. Issue identity includes the tracker host and scope.
function groupComposerThreads(
  threads: readonly Thread[],
  mode: typeof modes.Type,
  collapsed: ReadonlySet<string>,
) {
  const groupOf = new Map<Thread, Group>();
  if (mode === "recent") return { ordered: threads, groupOf };
  const counts = new Map<string, number>();
  for (const thread of threads) {
    if (thread.group) continue;
    for (const link of linearIssues(thread)) {
      const id = threadIssueKeyOf(link);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  const groups = new Map<string, Group>();
  const other: Thread[] = [];
  const ordered: Thread[] = [];
  for (const thread of threads) {
    if (thread.group) {
      ordered.push(thread);
      continue;
    }
    let issue: ThreadIssueLink | null = null;
    let best = 0;
    for (const link of linearIssues(thread)) {
      const count = counts.get(threadIssueKeyOf(link)) ?? 0;
      if (count > best) {
        issue = link;
        best = count;
      }
    }
    if (mode === "repeats" && best < 2) {
      ordered.push(thread);
      continue;
    }
    const id = issue ? "linear:" + encodeURIComponent(threadIssueKeyOf(issue)) : "other";
    let group = groups.get(id);
    if (!group) {
      group = { id, issue, members: [], collapsed: collapsed.has(id) };
      groups.set(id, group);
      (issue ? ordered : other).push(thread);
    }
    group.members.push(thread);
    groupOf.set(thread, group);
  }
  // A ticket may now have just one member if another thread chose a more common ticket.
  const rows: Thread[] = [];
  for (const first of [...ordered, ...other]) {
    const group = groupOf.get(first);
    if (!group || (mode === "repeats" && group.members.length === 1)) {
      groupOf.delete(first);
      rows.push(first);
    } else {
      for (const member of group.members) rows.push(member);
    }
  }
  return { ordered: rows, groupOf };
}

export function useComposerThreads(threads: readonly Thread[], inFolders: boolean) {
  const [mode] = useListMode();
  const [ids, setIds] = useLocalStorage("composer:collapsed-issues", none, collapsedIds);
  return {
    ...groupComposerThreads(threads, inFolders ? "recent" : mode, new Set(ids)),
    toggle(id: string) {
      setIds((current) =>
        current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(-200),
      );
    },
  };
}

export function ComposerIssueButton({
  threadRef,
  issues,
  onActivate,
  className,
}: {
  threadRef: ScopedThreadRef;
  issues: readonly ThreadIssueLink[];
  onActivate: () => void;
  className?: string;
}) {
  const offersIssues = useAtomValue(
    environmentPresentations.serverConfigsAtom,
    (configs) => configs.get(threadRef.environmentId)?.environment.capabilities.issues === true,
  );
  const single = issues.length === 1 && offersIssues ? issues[0] : undefined;
  return (
    <ThreadLinkedIssueBadgeControl
      render={
        <button
          type="button"
          className={cn(
            "inline-flex h-7 min-w-0 shrink-0 cursor-pointer items-center justify-center rounded-md px-1.5 font-normal text-sidebar-foreground/70 hover:bg-foreground/8 hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-current",
            className,
          )}
        />
      }
      environmentId={threadRef.environmentId}
      threadRef={threadRef}
      issues={issues}
      plain
      liveStatus={false}
      side="right"
      onActivate={onActivate}
      onOpenList={() => {
        const panel = useRightPanelStore.getState();
        if (single) panel.openIssue(threadRef, single);
        else panel.open(threadRef, "pull-requests");
        onActivate();
      }}
    />
  );
}

export function ComposerIssueHeading({
  group,
  toggle,
  thread,
  onActivate,
}: {
  group: Group;
  toggle: (id: string) => void;
  thread: Thread;
  onActivate: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  // The same Linear issue can have different local project IDs on two machines.
  const shared = group.issue;
  const issue = shared && linearIssues(thread).find((link) => threadIssueKeysEqual(link, shared));
  return (
    <li className="mt-1 grid list-none items-center has-[[data-attention=unread]]:[&>button]:font-semibold">
      <button
        type="button"
        data-sidebar-row={group.id}
        aria-expanded={!group.collapsed}
        aria-description={issue?.title}
        className="relative col-start-1 row-start-1 flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-sm font-normal text-sidebar-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-current"
        onClick={() => toggle(group.id)}
      >
        <ChevronDownIcon className={cn("size-3.5 shrink-0", group.collapsed && "-rotate-90")} />
        <span className={issue ? "sr-only" : "truncate"}>
          {issue?.displayKey ?? gt`Other threads`}
        </span>
        <span className="ms-auto flex items-center gap-2 text-xs tabular-nums">
          {group.collapsed ? <HiddenThreadDot threads={group.members} compact /> : null}
          {group.members.length}
        </span>
      </button>
      {issue ? (
        <ComposerIssueButton
          className="col-start-1 row-start-1 ms-7 max-w-[70%] justify-self-start"
          threadRef={threadRef}
          issues={[issue]}
          onActivate={() => onActivate(threadRef)}
        />
      ) : null}
    </li>
  );
}
