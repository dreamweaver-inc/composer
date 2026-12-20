import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  beginIssueCommentPost,
  editIssueCommentDraft,
  finishIssueCommentPost,
  issueCommentDraftAtom,
} from "@t3tools/client-runtime/state/issues";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  ISSUE_UPLOAD_MEDIA_MAX_BYTES,
  type EnvironmentId,
  type IssueCommentAudience,
  type IssueRef,
  type IssueScopeRef,
} from "@t3tools/contracts";
import { useMessages, msg, useGT } from "gt-react";
import { ArrowUpIcon, ChevronDownIcon, ImagePlusIcon } from "lucide-react";
import {
  useContext,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
} from "react";
import { flushSync } from "react-dom";

import {
  TextFieldDictationCover,
  TextFieldSpeechControls,
  useTextFieldSpeech,
} from "~/speech/useTextFieldSpeech";
import { cn } from "~/lib/utils";
import { issueEnvironment, refreshIssueLists } from "~/state/issues";
import { useAtomCommand } from "~/state/use-atom-command";
import { markdownProseDirection } from "~/textDirection";

import { ComposerSurface } from "../chat/ComposerSurface";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import {
  defaultImageAlt,
  extractImageFiles,
  formatMarkdownImage,
  isImageFile,
  readFileAsBase64,
  resolveImageMimeType,
} from "./issueImageUpload";

/** The thread composer's card, floating over the issue's timeline, with a comment as its message. */
export function IssueCommentComposer({
  environmentId,
  reference,
  issueUrl,
  blocked,
  audiences,
  canUploadMedia = false,
  mediaEnvironmentId,
  mediaScopeRef,
}: {
  environmentId: EnvironmentId;
  reference: IssueRef;
  issueUrl: string;
  /** Why the viewer cannot comment here; null when they can. */
  blocked: string | null;
  /** Each comment is an internal note unless the viewer picks a reply to the customer. */
  audiences: boolean;
  canUploadMedia?: boolean;
  mediaEnvironmentId?: EnvironmentId | undefined;
  mediaScopeRef?: IssueScopeRef | undefined;
}) {
  const m = useMessages();
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const draftAtom = issueCommentDraftAtom(environmentId, issueUrl);
  const { audience, body, posting: submitting } = useAtomValue(draftAtom);
  const setBody = (body: string) => editIssueCommentDraft(registry, draftAtom, { body });
  const resolvedMediaEnvId = mediaEnvironmentId ?? environmentId;
  const resolvedMediaScopeRef: IssueScopeRef = mediaScopeRef ?? {
    projectId: reference.projectId,
    tracker: reference.tracker,
    ...(reference.host === undefined ? {} : { host: reference.host }),
    scope: reference.scope,
  };
  const [uploadingCount, setUploadingCount] = useState(0);
  const [fileDropActive, setFileDropActive] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const comment = useAtomCommand(issueEnvironment.comment, { reportFailure: false });
  const uploadMedia = useAtomCommand(issueEnvironment.uploadMedia, { reportFailure: false });
  const locked = blocked !== null || submitting;
  const uploading = uploadingCount > 0;
  const speech = useTextFieldSpeech({
    environmentId,
    projectId: reference.projectId,
    ownerKey: JSON.stringify(["issue-comment", environmentId, reference]),
    text: body,
    textareaRef,
    onTextChange: setBody,
    disabled: locked,
  });

  const uploadImages = async (files: ReadonlyArray<File>) => {
    if (!canUploadMedia || locked || files.length === 0) return;
    for (const file of files) {
      if (!isImageFile(file)) continue;
      if (file.size === 0 || file.size > ISSUE_UPLOAD_MEDIA_MAX_BYTES) {
        toastManager.add({
          type: "error",
          title: m(msg("Image is too large")),
          description: m(msg("Images must be at most 10 MB.")),
        });
        continue;
      }
      setUploadingCount((count) => count + 1);
      let dataBase64: string;
      try {
        dataBase64 = await readFileAsBase64(file);
      } catch {
        setUploadingCount((count) => Math.max(0, count - 1));
        toastManager.add({
          type: "error",
          title: m(msg("Could not read image file")),
        });
        continue;
      }

      const result = await uploadMedia({
        environmentId: resolvedMediaEnvId,
        input: {
          projectId: resolvedMediaScopeRef.projectId,
          tracker: resolvedMediaScopeRef.tracker,
          ...(resolvedMediaScopeRef.host === undefined ? {} : { host: resolvedMediaScopeRef.host }),
          scope: resolvedMediaScopeRef.scope,
          fileName: file.name || "image.png",
          mimeType: resolveImageMimeType(file),
          dataBase64,
        },
      });
      setUploadingCount((count) => Math.max(0, count - 1));

      if (result._tag === "Failure") {
        toastManager.add({
          type: "error",
          title: m(msg("Image upload failed")),
          description: readableFailure(
            squashAtomCommandFailure(result),
            m(msg("The tracker refused the image upload.")),
          ),
        });
        continue;
      }

      const snippet = formatMarkdownImage(defaultImageAlt(file.name), result.value.assetUrl);
      const textarea = textareaRef.current;
      const current = registry.get(draftAtom).body;
      const start = textarea?.selectionStart ?? current.length;
      const end = textarea?.selectionEnd ?? start;
      const prefix = start > 0 && !current.slice(0, start).endsWith("\n") ? "\n" : "";
      const suffix = end < current.length && !current.slice(end).startsWith("\n") ? "\n" : "";
      setBody(`${current.slice(0, start)}${prefix}${snippet}${suffix}${current.slice(end)}`);
    }
  };

  const handlePaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    if (!canUploadMedia || locked) return;
    const files = extractImageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void uploadImages(files);
  };

  const handleDragOver = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!canUploadMedia || locked || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setFileDropActive(true);
  };

  const handleDrop = (event: ReactDragEvent<HTMLFormElement>) => {
    setFileDropActive(false);
    if (!canUploadMedia || locked) return;
    const files = extractImageFiles(event.dataTransfer);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void uploadImages(files);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length > 0) {
      void uploadImages(files);
    }
  };

  const submit = async (text: string) => {
    if (locked || uploading) return;
    const pending = beginIssueCommentPost(registry, draftAtom, text);
    if (pending === null) return;
    const form = textareaRef.current?.form;
    if (form?.contains(document.activeElement)) form.focus({ preventScroll: true });
    const result = await comment({
      environmentId,
      input: {
        ...reference,
        body: pending.body,
        ...(audiences ? { audience: pending.audience } : {}),
      },
    });
    flushSync(() =>
      finishIssueCommentPost(registry, draftAtom, pending, result._tag === "Success"),
    );
    if (document.activeElement === form) textareaRef.current?.focus({ preventScroll: true });
    if (result._tag === "Success") refreshIssueLists(environmentId);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: m(msg("The comment could not be posted")),
        description: readableFailure(
          squashAtomCommandFailure(result),
          m(msg("The tracker refused it.")),
        ),
      });
    }
  };
  const submitAfterDictation = () => speech.submitAfterDictation((text) => void submit(text));
  const submitDisabled =
    speech.preparing ||
    uploading ||
    (body.trim().length === 0 && !speech.blocksSubmission) ||
    locked;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-3">
      <ComposerSurface.Shell
        className={cn("pointer-events-auto", fileDropActive && "ring-2 ring-ring/70")}
      >
        <ComposerSurface.Host
          className={audiences && audience === "internal" ? "bg-warning-surface" : undefined}
        >
          <form
            tabIndex={-1}
            className="relative z-10 flex flex-col outline-none"
            onDragOver={handleDragOver}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setFileDropActive(false);
              }
            }}
            onDrop={handleDrop}
            onSubmit={(event) => {
              event.preventDefault();
              submitAfterDictation();
            }}
          >
            <TextFieldDictationCover speech={speech}>
              <textarea
                ref={textareaRef}
                dir={markdownProseDirection(body)}
                rows={2}
                className={cn(
                  "field-sizing-content max-h-64 w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-base text-foreground outline-none wrap-anywhere placeholder:text-muted-foreground/70 disabled:opacity-64 sm:text-sm",
                  // Two full lines above the audience row; the padding counts against min-height.
                  audiences ? "min-h-[calc(2lh+1rem)]" : "min-h-[2lh]",
                )}
                aria-label={gt`Add a comment`}
                placeholder={blocked ?? gt`Leave a comment`}
                value={body}
                // Lock while posting because success clears the draft.
                disabled={locked}
                readOnly={speech.freezesEditor}
                onPaste={handlePaste}
                onChange={(event) => setBody(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (
                    event.key === "Enter" &&
                    (event.metaKey || event.ctrlKey) &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault();
                    if (!event.repeat) submitAfterDictation();
                  }
                }}
              />
            </TextFieldDictationCover>
            <div className="flex flex-wrap items-center justify-end gap-2 px-2.5 pb-2.5">
              {audiences ? (
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="mr-auto"
                        disabled={locked}
                      />
                    }
                  >
                    {audience === "internal" ? gt`Internal note` : gt`Reply to customer`}
                    <ChevronDownIcon aria-hidden className="size-3" />
                  </MenuTrigger>
                  <MenuPopup align="start">
                    <MenuRadioGroup
                      value={audience}
                      onValueChange={(audience: IssueCommentAudience) =>
                        editIssueCommentDraft(registry, draftAtom, { audience })
                      }
                    >
                      <MenuRadioItem value="internal" closeOnClick>
                        {gt`Internal note`}
                      </MenuRadioItem>
                      <MenuRadioItem value="public" closeOnClick>
                        {gt`Reply to customer`}
                      </MenuRadioItem>
                    </MenuRadioGroup>
                  </MenuPopup>
                </Menu>
              ) : null}
              {canUploadMedia ? (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handleFileInputChange}
                  />
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={locked}
                    aria-label={uploading ? gt`Uploading image` : gt`Attach image`}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploading ? (
                      <Spinner size="sm" aria-hidden />
                    ) : (
                      <ImagePlusIcon aria-hidden className="size-3.5" />
                    )}
                  </Button>
                </>
              ) : null}
              <TextFieldSpeechControls speech={speech} disabled={locked} />
              <button
                type="submit"
                className="flex size-8 items-center justify-center rounded-full bg-message-action text-message-action-foreground shadow-xs transition-all duration-150 enabled:cursor-pointer enabled:shadow-message-action/24 enabled:inset-shadow-control-highlight hover:scale-105 hover:bg-message-action-hover active:shadow-none active:inset-shadow-control-pressed disabled:pointer-events-none disabled:bg-foreground/12 disabled:text-muted-foreground disabled:shadow-none"
                disabled={submitDisabled}
                aria-label={
                  submitting
                    ? gt`Posting comment`
                    : gt({ context: "verb, posts the comment" })`Comment`
                }
              >
                {submitting ? (
                  <Spinner size="sm" aria-hidden />
                ) : (
                  <ArrowUpIcon aria-hidden className="size-4" />
                )}
              </button>
            </div>
          </form>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
      {/* The chat composer's bottom inset, so the two cards line up side by side. */}
      <div
        aria-hidden
        className="h-[calc(env(safe-area-inset-bottom)+1rem)] sm:h-[calc(env(safe-area-inset-bottom)+1.25rem)]"
      />
    </div>
  );
}
