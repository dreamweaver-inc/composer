import type { ScopedThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "./hooks/useLocalStorage";
import { appAtomRegistry } from "./rpc/atomRegistry";

export type AdvanceReason = "sent" | "skip";

type AdvanceToNextThread = (sourceKey: string, reason: AdvanceReason) => void;

let openFromSidebar: AdvanceToNextThread | null = null;

export function registerAdvanceToNextThread(open: AdvanceToNextThread): () => void {
  openFromSidebar = open;
  return () => {
    if (openFromSidebar === open) openFromSidebar = null;
  };
}

/** The sidebar owns the order for both accepted sends and empty jumps. */
export function advanceToNextThread(sourceKey: string, reason: AdvanceReason): void {
  openFromSidebar?.(sourceKey, reason);
}

export const DEFAULT_QUEUE_CUE_MS = 250;
export const MAX_QUEUE_CUE_MS = 1000;
const durationSchema = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: MAX_QUEUE_CUE_MS }),
);

export function useQueueCueDuration() {
  return useLocalStorage("composer:queue-cue-ms", DEFAULT_QUEUE_CUE_MS, durationSchema);
}

// Transient so clicking a thread or revisiting a history entry never replays the cue.
export const queueDestinationAtom = Atom.make<ScopedThreadRef | null>(null).pipe(Atom.keepAlive);

export function openQueueDestination(
  destination: ScopedThreadRef,
  durationMs: number,
  navigate: (thread: ScopedThreadRef) => Promise<void>,
) {
  appAtomRegistry.set(queueDestinationAtom, durationMs === 0 ? null : destination);
  void navigate(destination).finally(() => {
    if (durationMs === 0) return;
    window.setTimeout(() => {
      // Each jump gets a fresh ref, even on a rapid A → B → A round trip.
      if (appAtomRegistry.get(queueDestinationAtom) === destination) {
        appAtomRegistry.set(queueDestinationAtom, null);
      }
    }, durationMs);
  });
}
