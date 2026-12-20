import {
  CommandId,
  type OrchestrationV2AppThread,
  type OrchestrationV2Command,
} from "@t3tools/contracts";

// Every host already echoes title request IDs. This also identifies background updates on
// older hosts, without adding a new command or making manual regeneration look automatic.
const prefix = "command:follow-up-title:";
export const titleRefreshId = (id: CommandId) => CommandId.make(`${prefix}${id}`);
export const isTitleRefresh = (id: string) => id.startsWith(prefix);
export const titleRefreshDelayMs = 3_000;

export function canRefreshTitle(
  thread: Pick<
    OrchestrationV2AppThread,
    "titleRenamed" | "titleRegeneration" | "archivedAt" | "deletedAt"
  >,
) {
  // Only a generated title opts in. Older threads with unknown provenance and named launches
  // keep their titles until the user explicitly regenerates one.
  return (
    thread.titleRenamed === false &&
    thread.archivedAt === null &&
    thread.deletedAt === null &&
    (thread.titleRegeneration == null || isTitleRefresh(thread.titleRegeneration.requestId))
  );
}

export function shouldRefreshTitle(
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
) {
  if (
    command.createdBy !== "user" ||
    (command.creationSource !== "web" && command.creationSource !== "mobile") ||
    command.notification ||
    command.delegatedCompletion ||
    command.scheduledTaskId ||
    command.senderThreadId ||
    command.guestMessageId ||
    command.sourcePlanRef ||
    command.restartContinuationOfRunId ||
    command.manualContinuationOfRunId ||
    command.usageLimitContinuationOfRunId ||
    command.steerFollowUpOfRunId ||
    command.idleCompaction
  )
    return false;
  if (command.attachments.length > 0) return true;
  const text = command.text.trim();
  if (!/[\p{L}\p{N}]/u.test(text) || /^\/(?:compact|logout|clear|stop|resume)\b/iu.test(text))
    return false;
  return !/^(?:ok(?:ay)?(?:,? thanks)?|yep|yeah|yes|no|nope|sure|done|go|go ahead|do it|continue|keep going|proceed|thanks?|thank you|status|retry|try again|ship it)[\s\p{P}]*$/iu.test(
    text,
  );
}
