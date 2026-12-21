import { groupIssues, issueMoreFailureForHost } from "@t3tools/client-runtime/issue-list";
import type { IssueListEntry, IssueListInput, ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  CircleDashedIcon,
  CircleIcon,
  CircleDotIcon,
  CircleGaugeIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { useDebouncedValue } from "~/state/queries";
import { LinearIcon } from "../Icons";
import { usePagedIssues } from "../issue/usePagedIssues";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const host = "linear.app";
const stages = ["Backlog", "Todo", "In Progress", "In Review"];
const boardInput: IssueListInput = { host, state: "open", involvement: "all", limit: 200 };

function StageIcon({ name }: { name: string }) {
  if (name === "Backlog")
    return <CircleDashedIcon aria-hidden className="size-3.5 text-muted-foreground" />;
  if (name === "In Progress")
    return <CircleGaugeIcon aria-hidden className="size-3.5 text-warning" />;
  if (name === "In Review") return <CircleDotIcon aria-hidden className="size-3.5 text-info" />;
  return <CircleIcon aria-hidden className="size-3.5 text-muted-foreground" />;
}

function jump(strip: HTMLDivElement | null, index: number) {
  strip?.children
    .item(index)
    ?.scrollIntoView({ inline: "start", block: "nearest", behavior: "instant" });
}

function BoardColumns({ rows, partial }: { rows: readonly IssueListEntry[]; partial: boolean }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const groups = new Map(stages.map((name) => [name, [] as IssueListEntry[]]));
  for (const row of rows) {
    const name = row.state.name;
    // The active workflow starts after triage. Keep custom open workflow states accessible.
    if (row.state.category !== "open" || name === "Triage") continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(row);
  }
  const names = [...groups.keys()];
  const preferred = groups.get("In Progress")?.length
    ? "In Progress"
    : names.find((name) => groups.get(name)!.length);
  const active = selected && groups.has(selected) ? selected : preferred;
  const strip = useRef<HTMLDivElement>(null);
  const initial = active ? names.indexOf(active) : -1;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Position a narrow board at the first matching column before paint.
  useLayoutEffect(() => {
    jump(strip.current, initial);
  }, [initial]);
  if (!preferred)
    return (
      <p
        role="status"
        className="py-6 text-center text-xs text-muted-foreground"
      >{gt`No matching issues`}</p>
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-0.5 text-2xs @max-[15rem]/board:text-3xs">
        {names.map((name, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={name === active}
            className="cursor-pointer rounded-md px-1.5 py-1 text-muted-foreground @max-[15rem]/board:px-0.5 hover:text-foreground aria-pressed:bg-foreground/6 aria-pressed:text-foreground"
            onClick={() => {
              setSelected(name);
              jump(strip.current, i);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div
        ref={strip}
        data-linear-columns=""
        className="flex min-h-0 flex-1 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain pb-1"
      >
        {[...groups].map(([name, items]) => (
          <section
            key={name}
            aria-label={name}
            className="flex min-w-full flex-1 @min-[24rem]/board:min-w-[calc(50%_-_0.25rem)] @min-[35rem]/board:min-w-[calc((100%_-_1rem)_/_3)] @min-[46rem]/board:min-w-[calc(25%_-_0.375rem)] snap-start flex-col rounded-xl bg-foreground/3 p-1.5"
          >
            <div className="flex items-center gap-2 px-1.5 pt-1 pb-2.5 text-xs font-medium">
              <StageIcon name={name} />
              <span className="truncate">{name}</span>
              <span className="ms-auto text-muted-foreground tabular-nums">
                {items.length}
                {partial ? "+" : null}
              </span>
            </div>
            <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain">
              {items.map((entry) => {
                const open = expanded === entry.url;
                const by = entry.assignees.map((member) => member.name || member.login).join(", ");
                return (
                  <div
                    key={entry.url}
                    className="rounded-lg border border-foreground/8 bg-background hover:border-foreground/20"
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      className="block w-full cursor-pointer rounded-lg p-2.5 text-start"
                      onClick={() => {
                        setExpanded(open ? null : entry.url);
                        setSelected(name);
                      }}
                    >
                      <span
                        dir="auto"
                        className={cn(
                          "block text-sm leading-snug wrap-anywhere",
                          !open && "line-clamp-3",
                        )}
                      >
                        {entry.title}
                      </span>
                      <span className="mt-2 flex items-baseline justify-between gap-2 text-2xs text-muted-foreground">
                        <span className="shrink-0 font-mono text-foreground/75">
                          {entry.displayKey}
                        </span>
                        <span className={open ? "text-end wrap-anywhere" : "truncate"}>
                          {by || gt`Unassigned`}
                        </span>
                      </span>
                    </button>
                    {open ? (
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 pb-2.5 text-xs text-info hover:underline"
                      >
                        {gt`Open in Linear`}
                        <ArrowUpRightIcon aria-hidden className="size-3" />
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

export function LinearBoardPanel({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const { environments } = useEnvironments();
  const projects = useProjects();
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const search = useDebouncedValue(query.trim(), 180);
  const input: IssueListInput = {
    ...boardInput,
    involvement: mine ? "assigned" : "all",
    ...(search ? { query: search } : {}),
  };
  const targets = environments
    .filter(
      (env) =>
        env.connection.phase === "connected" && env.serverConfig?.environment.capabilities.issues,
    )
    .map(({ environmentId }) => ({ environmentId, input }));
  const { list, held, loadingMore, loadMore } = usePagedIssues(targets);
  const group = groupIssues(held, search, projects).find(
    (group) => group.tracker.tracker === "linear",
  );
  const busy = list.isPending || query.trim() !== search;
  const error = list.error ?? [...held.values()].flatMap((page) => page.errors)[0]?.message;
  const scopes = new Set(
    [...held.values()].flatMap(
      (page) =>
        page.answer.scopes
          ?.filter((scope) => scope.tracker === "linear")
          .map((scope) => scope.scope) ?? [],
    ),
  );
  const needsSetup = !busy && !group?.tracker.configured && !error;
  const supported = targets.length > 0;
  return (
    <div
      data-linear-board=""
      className="@container/board flex size-full min-w-0 flex-col gap-2 bg-background p-3"
    >
      <div className="flex items-center gap-2">
        <LinearIcon aria-hidden className="size-4 shrink-0" />
        <h2 className="shrink-0 text-sm font-medium">{gt`Active Board`}</h2>
        <span className="ms-auto truncate text-xs text-muted-foreground">
          {[...scopes].join(", ")}
        </span>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Refresh`}
          disabled={busy || !supported}
          onClick={list.refresh}
        >
          <RefreshCwIcon className={cn("size-3.5", busy && "motion-safe:animate-spin")} />
        </Button>
      </div>
      {!supported ? (
        <p className="text-xs text-muted-foreground">{gt`Update this environment's T3 Code server to browse issues.`}</p>
      ) : needsSetup ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <LinearIcon aria-hidden className="size-6" />
          <p>{gt`Link a Linear team to a project to view its issues here.`}</p>
          <Button
            size="sm"
            variant="outline"
            render={
              <Link
                to="/settings/source-control"
                search={{
                  machine:
                    targets.find((target) => target.environmentId === threadRef.environmentId)
                      ?.environmentId ?? targets[0]?.environmentId,
                }}
                hash="issue-trackers"
              />
            }
          >{gt`Connect Linear in settings`}</Button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Input
              size="sm"
              type="search"
              className="min-w-0 flex-1"
              placeholder={gt`Search issues`}
              aria-label={gt`Search issues`}
              maxLength={200}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            <div className="flex rounded-md bg-foreground/5 p-0.5">
              {[gt`Team`, gt`Mine`].map((title, index) => (
                <button
                  key={title}
                  type="button"
                  aria-pressed={mine === (index === 1)}
                  onClick={() => setMine(index === 1)}
                  className="cursor-pointer rounded-sm px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground"
                >
                  {title}
                </button>
              ))}
            </div>
          </div>
          {error ? (
            <p role="alert" className="text-xs text-destructive wrap-anywhere">
              {error}
            </p>
          ) : null}
          {!group && busy ? (
            <p
              role="status"
              className="py-6 text-center text-xs text-muted-foreground"
            >{gt`Loading…`}</p>
          ) : null}
          {group ? (
            <BoardColumns
              key={JSON.stringify([mine, search])}
              rows={group.rows}
              partial={group.more.length > 0}
            />
          ) : null}
          {group?.more.map((environmentId) => {
            const page = held.get(environmentId)!;
            const failure = issueMoreFailureForHost(page, host);
            return (
              <Button
                key={environmentId}
                size="xs"
                variant="ghost-muted"
                disabled={!!page.rereading || loadingMore !== null}
                onClick={() => void loadMore(environmentId, host)}
              >
                {failure ? gt`Retry` : loadingMore ? gt`Loading…` : gt`Load more`}
              </Button>
            );
          })}
        </>
      )}
    </div>
  );
}
