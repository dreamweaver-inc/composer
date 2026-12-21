import { T, useGT } from "gt-react";
import { ListTreeIcon } from "lucide-react";
import { isTriagePrompt } from "@t3tools/shared/triagePrompt";
import type { EnvironmentId } from "@t3tools/contracts";
import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useEnvironments } from "~/state/environments";
import { TriageDraftHero } from "./TriageDraftHero";

export function DraftHeroHeadline({
  draftId,
  environmentId,
  isScratchDraft,
}: {
  readonly draftId: DraftId | null;
  readonly environmentId: EnvironmentId;
  readonly isScratchDraft: boolean;
}) {
  const gt = useGT();
  const { environments } = useEnvironments();
  const config = environments.find((entry) => entry.environmentId === environmentId);
  // A boolean, so typing in a draft does not re-render the hero.
  const isTriageDraftPrompt = useComposerDraftStore((store) =>
    draftId ? isTriagePrompt(store.getComposerDraft(draftId)?.prompt ?? "") : false,
  );
  const groupName = useComposerDraftStore((store) =>
    draftId ? (store.getDraftSession(draftId)?.group?.name ?? null) : null,
  );
  if (isScratchDraft && isTriageDraftPrompt) {
    return (
      <TriageDraftHero
        machineLabel={config?.label ?? null}
        serverVersion={config?.serverConfig?.environment.serverVersion ?? null}
      />
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      <h1 className="w-full text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl [@media(max-height:28rem)]:sr-only">
        <T>
          Time to <em className="italic">Goon</em>.
        </T>
      </h1>
      {groupName === null || !config?.serverConfig?.settings.threadGroupsEnabled ? null : (
        <p className="mt-2 flex max-w-full items-center justify-center gap-1.5 text-muted-foreground text-sm">
          <ListTreeIcon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{gt`In group ${{ name: groupName }}`}</span>
        </p>
      )}
    </div>
  );
}
