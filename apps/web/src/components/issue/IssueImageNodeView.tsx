import {
  ISSUE_TRACKER_MEDIA_ASSET,
  type EnvironmentId,
  type IssueScopeRef,
} from "@t3tools/contracts";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { useGT } from "gt-react";
import { ExternalLinkIcon, LoaderCircleIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { createContext, use, useState } from "react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";

export interface IssueImageEditorContextValue {
  readonly environmentId: EnvironmentId;
  readonly scopeRef: IssueScopeRef;
  readonly editable: boolean;
}

export const IssueImageEditorContext = createContext<IssueImageEditorContextValue | null>(null);

function isLinearUploadUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.toLowerCase() === "uploads.linear.app";
  } catch {
    return false;
  }
}

export function IssueImageNodeView({ node, deleteNode, selected }: NodeViewProps) {
  const gt = useGT();
  const context = use(IssueImageEditorContext);
  const rawSrc = typeof node.attrs.src === "string" ? node.attrs.src : "";
  const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
  const uploading = node.attrs.uploading === true;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const needsLinearProxy =
    context !== null &&
    !uploading &&
    context.scopeRef.tracker === "linear" &&
    isLinearUploadUrl(rawSrc);

  const proxied = useAssetUrlState(
    needsLinearProxy ? context.environmentId : null,
    needsLinearProxy
      ? {
          _tag: ISSUE_TRACKER_MEDIA_ASSET,
          projectId: context.scopeRef.projectId,
          tracker: context.scopeRef.tracker,
          ...(context.scopeRef.host === undefined ? {} : { host: context.scopeRef.host }),
          scope: context.scopeRef.scope,
          url: rawSrc,
        }
      : null,
  );

  const resolvedSrc = needsLinearProxy
    ? proxied._tag === "Success"
      ? proxied.url
      : null
    : rawSrc || null;
  const loadFailed =
    (needsLinearProxy && proxied._tag === "Failure") ||
    (resolvedSrc !== null && failedSrc === resolvedSrc);

  return (
    <NodeViewWrapper
      className={cn(
        "group/img relative my-2 inline-block max-w-full rounded-lg align-top",
        selected && "ring-2 ring-ring ring-offset-1 ring-offset-background",
      )}
      contentEditable={false}
    >
      {loadFailed ? (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0" />
          <span>{alt ? gt`Image unavailable · ${{ name: alt }}` : gt`Image unavailable`}</span>
        </div>
      ) : resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={alt}
          draggable={false}
          onError={() => setFailedSrc(resolvedSrc)}
          className={cn(
            "block max-h-[26rem] max-w-full rounded-lg border border-border/60 object-contain",
            uploading && "opacity-65",
          )}
        />
      ) : (
        <div className="flex h-28 w-52 items-center justify-center rounded-lg border border-border/60 bg-muted/30 text-xs text-muted-foreground">
          <LoaderCircleIcon aria-hidden className="mr-1.5 size-3.5 animate-spin" />
          {gt`Loading image…`}
        </div>
      )}

      {uploading ? (
        <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-popover/90 px-2 py-1 text-xs font-medium text-popover-foreground shadow-sm ring-1 ring-border/60">
            <LoaderCircleIcon aria-hidden className="size-3 animate-spin" />
            {gt`Uploading…`}
          </span>
        </div>
      ) : (
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded-md bg-popover/90 p-0.5 opacity-0 shadow-sm ring-1 ring-border/60 transition-opacity group-hover/img:opacity-100 focus-within:opacity-100">
          {rawSrc && /^https?:\/\//i.test(rawSrc) ? (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Open image in browser`}
              render={<a href={rawSrc} target="_blank" rel="noopener noreferrer" />}
            >
              <ExternalLinkIcon aria-hidden className="size-3" />
            </Button>
          ) : null}
          {context?.editable ? (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Remove image`}
              onClick={() => deleteNode()}
            >
              <Trash2Icon aria-hidden className="size-3" />
            </Button>
          ) : null}
        </div>
      )}
    </NodeViewWrapper>
  );
}
