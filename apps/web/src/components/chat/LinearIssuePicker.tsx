import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type IssueListEntry,
  type IssueScopeRef,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { Link2Icon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";

import { issueEnvironment } from "~/state/issues";
import { environmentPresentations } from "~/state/presentation";
import { useDebouncedValue } from "~/state/queries";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { Button } from "../ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "../ui/command";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { ThreadDetailsControl } from "./ThreadDetailsControl";

type Candidate = Pick<
  IssueListEntry,
  "projectId" | "tracker" | "host" | "scope" | "key" | "displayKey" | "title" | "url"
>;
type PickerProps = { threadRef: ScopedThreadRef; projectId: ProjectId };

export function LinearIssuePicker({ threadRef, projectId }: PickerProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const offersIssues = useAtomValue(
    environmentPresentations.serverConfigsAtom,
    (configs) => configs.get(threadRef.environmentId)?.environment.capabilities.issues === true,
  );
  const canLink = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  if (!offersIssues || !canLink) return null;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
    >
      <PopoverTrigger render={<ThreadDetailsControl part="row" tone="muted" />}>
        <Link2Icon aria-hidden />
        {gt`Link Linear issue`}
      </PopoverTrigger>
      <PopoverPopup padding="none" width="lg" align="end" aria-label={gt`Link Linear issue`}>
        <LinearSearch
          threadRef={threadRef}
          projectId={projectId}
          pending={pending}
          setPending={setPending}
          close={() => setOpen(false)}
        />
      </PopoverPopup>
    </Popover>
  );
}

function LinearSearch({
  threadRef: { environmentId, threadId },
  projectId,
  pending,
  setPending,
  close,
}: PickerProps & { pending: boolean; setPending: (pending: boolean) => void; close: () => void }) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Candidate | null>(null);
  const busy = useRef(false);
  const title = query.trim();
  const term =
    /^https:\/\/linear\.app\/[^/]+\/issue\/([A-Z][A-Z0-9_]*-[1-9]\d*)(?:[/?#]|$)/i.exec(
      title,
    )?.[1] ?? title;
  const search = useDebouncedValue(term, 180);
  const request = useEnvironmentQuery(
    issueEnvironment.list({
      environmentId,
      input: {
        projectId,
        host: "linear.app",
        limit: 12,
        state: search ? "all" : "open",
        ...(search ? { query: search } : {}),
      },
    }),
  );
  const canCreate = useAtomValue(issueEnvironment.create.permissionAtom(environmentId));
  const create = useAtomCommand(issueEnvironment.create, { reportFailure: false });
  const link = useAtomCommand(threadEnvironment.linkIssue, { reportFailure: false });

  function submit(target: Candidate | IssueScopeRef) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    void linkToThread(target)
      .catch((cause) => setError(readableFailure(cause, gt`Could not link the issue`)))
      .finally(() => {
        busy.current = false;
        setPending(false);
      });
  }

  async function linkToThread(target: Candidate | IssueScopeRef) {
    let issue: Candidate;
    if ("key" in target) {
      issue = target;
    } else {
      const { tracker, scope, host = "linear.app" } = target;
      const result = await create({
        environmentId,
        input: { projectId, tracker, host, scope, title, body: "", labels: [], assignees: [] },
      });
      if (result._tag === "Failure") {
        setError(readableFailure(squashAtomCommandFailure(result), gt`Could not create the issue`));
        return;
      }
      issue = { projectId, tracker, host, scope, title, ...result.value };
      // If the second request fails, retry only the link, never the creation.
      setCreated(issue);
      request.refresh();
    }
    const { tracker, host, scope, key, url, displayKey } = issue;
    const result = await link({
      environmentId,
      input: {
        threadId,
        tracker,
        host,
        scope,
        key,
        projectId: issue.projectId,
        url,
        displayKey,
        title: issue.title,
        source: "manual",
      },
    });
    if (result._tag === "Failure") {
      setError(readableFailure(squashAtomCommandFailure(result), gt`Could not link the issue`));
      return;
    }
    close();
  }

  const data = request.data;
  const tracker = data?.trackers.find((entry) => entry.tracker === "linear");
  const matches = data?.entries.filter((entry) => entry.tracker === "linear") ?? [];
  const loading = search !== term || request.isPending || (!data && !request.error);
  const failure = request.error ?? data?.errors[0]?.message;
  const scopes =
    data?.scopes?.filter((scope) => scope.tracker === "linear" && scope.projectId === projectId) ??
    [];
  const needsSetup = !tracker?.configured || (data?.scopes !== undefined && scopes.length === 0);
  const offerCreate =
    !loading &&
    !failure &&
    !needsSetup &&
    canCreate &&
    tracker?.capabilities?.create &&
    title.length > 0 &&
    !/^(?:https?:\/\/|(?:[A-Z][A-Z0-9_]*-|#)?\d+$)/i.test(title) &&
    !matches.some((entry) => entry.title.toLowerCase() === title.toLowerCase());

  return (
    <div className="flex min-w-0 flex-col [--command-shell-inset:--spacing(2)]">
      {created ? (
        <div className="p-2">
          <Button
            variant="ghost"
            className="w-full"
            disabled={pending}
            onClick={() => submit(created)}
          >
            {pending ? <Spinner /> : <Link2Icon aria-hidden />}
            {gt`Link ${{ key: created.displayKey }}`}
          </Button>
        </div>
      ) : (
        <>
          <Command
            mode="none"
            value={query}
            onValueChange={(value) => {
              setQuery(value);
              setError(null);
            }}
            aria-label={gt`Link Linear issue`}
          >
            <CommandInput
              placeholder={gt`Search Linear by title or ID…`}
              aria-label={gt`Search Linear by title or ID…`}
              maxLength={200}
              disabled={pending}
            />
            <CommandList className="max-h-72 overflow-y-auto">
              {loading ? (
                <div
                  role="status"
                  className="flex items-center justify-center gap-2 py-3 text-sm text-muted-foreground"
                >
                  <Spinner size="sm" />
                  {gt`Searching…`}
                </div>
              ) : (
                <>
                  {matches.map((issue) => (
                    <CommandItem
                      key={issue.url}
                      value={issue.displayKey}
                      disabled={pending}
                      onClick={() => submit(issue)}
                    >
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        {issue.displayKey}
                      </span>
                      <span className="truncate" dir={textDirection(issue.title)}>
                        {issue.title}
                      </span>
                    </CommandItem>
                  ))}
                  {failure ? (
                    <div className="flex items-center justify-between gap-2 p-2 text-sm text-muted-foreground">
                      <span role="alert">{failure}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={request.refresh}
                      >{gt`Retry`}</Button>
                    </div>
                  ) : needsSetup ? (
                    <Button
                      variant="ghost"
                      className="w-full"
                      render={<Link to="/settings/source-control" />}
                    >{gt`Connect Linear in settings`}</Button>
                  ) : matches.length === 0 ? (
                    <div
                      role="status"
                      className="px-2 py-3 text-center text-sm text-muted-foreground"
                    >{gt`No matching issues`}</div>
                  ) : null}
                </>
              )}
            </CommandList>
          </Command>
          {offerCreate ? (
            <div className="border-t border-foreground/8 p-1.5">
              {scopes.map((scope) => (
                <Button
                  key={scope.scope}
                  className="w-full justify-start"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => submit(scope)}
                >
                  <PlusIcon aria-hidden />
                  <span className="truncate font-normal">{gt`Create “${{ title }}”`}</span>
                  <span className="ms-auto shrink-0 font-normal text-muted-foreground">
                    {scope.scope}
                  </span>
                </Button>
              ))}
            </div>
          ) : null}
        </>
      )}
      {error ? (
        <div role="alert" className="px-3 pb-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
    </div>
  );
}
