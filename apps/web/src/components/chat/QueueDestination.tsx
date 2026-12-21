import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { queueDestinationAtom } from "../../advanceToNextThread";
import { ThreadCharacter } from "../ThreadCharacter";

export function QueueDestination({ thread, title }: { thread: ScopedThreadRef; title: string }) {
  const target = useAtomValue(queueDestinationAtom);
  if (target?.environmentId !== thread.environmentId || target.threadId !== thread.threadId) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      data-queue-destination=""
      className="absolute inset-0 z-60 grid place-items-center overflow-hidden bg-background px-6 text-foreground select-none"
    >
      <div className="flex min-w-0 max-w-full items-center gap-3 text-2xl leading-tight font-medium tracking-tight">
        <span className="flex shrink-0 text-4xl">
          <ThreadCharacter thread={thread} size="chip" />
        </span>
        <span dir="auto" className="line-clamp-2 min-w-0 text-center text-balance wrap-anywhere">
          {title}
        </span>
      </div>
    </div>
  );
}
