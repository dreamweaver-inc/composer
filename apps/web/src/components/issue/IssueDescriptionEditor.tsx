import {
  ISSUE_UPLOAD_MEDIA_MAX_BYTES,
  type EnvironmentId,
  type IssueRef,
  type IssueScopeRef,
} from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { InputRule, type Editor } from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Image } from "@tiptap/extension-image";
import { Link } from "@tiptap/extension-link";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { TextSelection } from "@tiptap/pm/state";
import { EditorContent, ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  AlertCircleIcon,
  CheckIcon,
  Code2Icon,
  GripVerticalIcon,
  ImagePlusIcon,
  LoaderCircleIcon,
  PlusIcon,
  RefreshCwIcon,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { resolveDiffThemeName } from "~/lib/diffRendering";
import { cn } from "~/lib/utils";
import { issueEnvironment, refreshIssueLists } from "~/state/issues";
import { useAtomCommand } from "~/state/use-atom-command";

import { ComposerCodeBlockNodeView } from "../chat/ComposerCodeBlockNodeView";
import { composerCodeBlockHighlight } from "../composerCodeBlockHighlight";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { IssueImageEditorContext, IssueImageNodeView } from "./IssueImageNodeView";
import {
  defaultImageAlt,
  extractImageFiles,
  formatMarkdownImage,
  isImageFile,
  readFileAsBase64,
  resolveImageMimeType,
} from "./issueImageUpload";
import {
  detectTriggerAtSelection,
  IssueMentionMenu,
  IssueSelectionBubbleToolbar,
  IssueSlashMenu,
  IssueTableToolbar,
  useSlashCommandItems,
  type MentionOption,
  type SlashCommandItem,
  type TriggerQueryState,
} from "./IssueRichTextMenus";
import {
  looksLikeStructuredMarkdown,
  markdownToTiptapDoc,
  tiptapDocToMarkdown,
} from "./issueRichTextMarkdown";

const AUTOSAVE_DEBOUNCE_MS = 900;
const SAVED_BADGE_DURATION_MS = 2_000;
let nextUploadSequence = 0;

export type IssueDescriptionSaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

interface HoveredBlock {
  readonly index: number;
  readonly top: number;
}

interface DragTarget {
  readonly insertBeforeIndex: number;
  readonly lineTop: number;
}

const IssueCodeBlockExtension = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      language: { default: "" },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ComposerCodeBlockNodeView);
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Mod-Enter": () => this.editor.commands.exitCode(),
      Tab: () => {
        if (!this.editor.isActive("codeBlock")) return false;
        return this.editor.commands.insertContent("  ");
      },
    };
  },
});

const IssueImageExtension = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      uploading: { default: false },
      uploadId: { default: null },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(IssueImageNodeView);
  },
});

const IssueTaskItemExtension = TaskItem.extend({
  addInputRules() {
    return [
      ...(this.parent?.() ?? []),
      // Linear-style shorthand: typing `[] ` or `[x] ` starts a checklist immediately.
      new InputRule({
        find: /^\s*\[([ xX]?)\]\s$/,
        handler: ({ range, match, chain }) => {
          const checked = (match[1] ?? "").toLowerCase() === "x";
          chain()
            .deleteRange(range)
            .toggleTaskList()
            .updateAttributes("taskItem", { checked })
            .run();
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Tab: () => this.editor.commands.sinkListItem("taskItem"),
      "Shift-Tab": () => this.editor.commands.liftListItem("taskItem"),
    };
  },
}).configure({ nested: true });

function clampPopoverX(left: number, width: number): number {
  const pad = 12;
  const max = Math.max(pad, window.innerWidth - width - pad);
  return Math.max(pad, Math.min(left, max));
}

function clampPopoverY(preferredTop: number, fallbackBottom: number, height: number): number {
  const pad = 12;
  if (preferredTop + height <= window.innerHeight - pad) {
    return Math.max(pad, preferredTop);
  }
  return Math.max(pad, fallbackBottom - height);
}

function moveTopLevelBlock(editor: Editor, fromIndex: number, insertBeforeIndex: number): boolean {
  const doc = editor.state.doc;
  if (fromIndex < 0 || fromIndex >= doc.childCount) return false;
  if (insertBeforeIndex === fromIndex || insertBeforeIndex === fromIndex + 1) return false;

  const positions: Array<{ start: number; end: number }> = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    positions.push({ start: offset, end: offset + child.nodeSize });
    offset += child.nodeSize;
  }

  const movingNode = doc.child(fromIndex);
  const movingRange = positions[fromIndex]!;
  const tr = editor.state.tr;
  const targetPos =
    insertBeforeIndex >= doc.childCount ? doc.content.size : positions[insertBeforeIndex]!.start;

  if (insertBeforeIndex > fromIndex) {
    tr.insert(targetPos, movingNode);
    tr.delete(movingRange.start, movingRange.end);
    const mapped = tr.mapping.map(targetPos, -1);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(mapped, tr.doc.content.size))));
  } else {
    tr.delete(movingRange.start, movingRange.end);
    tr.insert(targetPos, movingNode);
    tr.setSelection(
      TextSelection.near(tr.doc.resolve(Math.min(targetPos + 1, tr.doc.content.size))),
    );
  }
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

export function IssueDescriptionEditor({
  environmentId,
  reference,
  mediaEnvironmentId,
  mediaScopeRef,
  body,
  editable,
  canUploadMedia,
  rawMode,
  onToggleRawMode,
  onSaveStatusChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly reference: IssueRef;
  readonly mediaEnvironmentId?: EnvironmentId | undefined;
  readonly mediaScopeRef?: IssueScopeRef | undefined;
  readonly body: string;
  readonly editable: boolean;
  readonly canUploadMedia: boolean;
  readonly rawMode: boolean;
  readonly onToggleRawMode: () => void;
  readonly onSaveStatusChange?: (status: IssueDescriptionSaveStatus) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const resolvedMediaEnvId = mediaEnvironmentId ?? environmentId;
  const resolvedMediaScopeRef: IssueScopeRef = mediaScopeRef ?? {
    projectId: reference.projectId,
    tracker: reference.tracker,
    ...(reference.host === undefined ? {} : { host: reference.host }),
    scope: reference.scope,
  };
  const editorRef = useRef<Editor | null>(null);
  const updateIssue = useAtomCommand(issueEnvironment.update, { reportFailure: false });
  const uploadMedia = useAtomCommand(issueEnvironment.uploadMedia, { reportFailure: false });

  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rawTextareaRef = useRef<HTMLTextAreaElement>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lastPropBodyRef = useRef(body);
  const lastSyncedBodyRef = useRef(body);
  const latestDraftRef = useRef(body);
  const dirtyRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const inFlightSaveRef = useRef(false);
  const queuedSaveRef = useRef(false);
  const activeUploadCountRef = useRef(0);

  const [saveStatus, setSaveStatus] = useState<IssueDescriptionSaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [remoteConflictBody, setRemoteConflictBody] = useState<string | null>(null);
  const [rawDraft, setRawDraft] = useState(body);

  // Floating UI state
  const [trigger, setTrigger] = useState<TriggerQueryState | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [bubblePos, setBubblePos] = useState<{ top: number; left: number } | null>(null);
  const [linkEditorOpen, setLinkEditorOpen] = useState(false);
  const [tableBarPos, setTableBarPos] = useState<{ top: number; left: number } | null>(null);

  // Drag-to-reorder block handle state
  const [hoveredBlock, setHoveredBlock] = useState<HoveredBlock | null>(null);
  const [draggingBlockIndex, setDraggingBlockIndex] = useState<number | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [fileDropActive, setFileDropActive] = useState(false);

  const mentionOptionsRef = useRef<ReadonlyArray<MentionOption>>([]);
  const slashItems = useSlashCommandItems(
    trigger?.kind === "slash" ? trigger.query : "",
    canUploadMedia && editable,
  );
  const slashItemsRef = useRef(slashItems);
  const triggerRef = useRef(trigger);
  const menuIndexRef = useRef(menuIndex);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- expose latest menu state to ProseMirror keyboard handlers
  useEffect(() => {
    slashItemsRef.current = slashItems;
    triggerRef.current = trigger;
    menuIndexRef.current = menuIndex;
  }, [slashItems, trigger, menuIndex]);

  const setStatus = useStableCallback((next: IssueDescriptionSaveStatus) => {
    setSaveStatus(next);
    onSaveStatusChange?.(next);
  });

  const clearAutosaveTimer = () => {
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  };

  const flushSave = useStableCallback(async (force = false) => {
    clearAutosaveTimer();
    if (!editable) return;
    if (activeUploadCountRef.current > 0 && !force) return;
    if (inFlightSaveRef.current) {
      queuedSaveRef.current = true;
      return;
    }

    inFlightSaveRef.current = true;
    while (true) {
      queuedSaveRef.current = false;
      const nextBody = latestDraftRef.current;
      if (!dirtyRef.current || nextBody === lastSyncedBodyRef.current) {
        dirtyRef.current = false;
        break;
      }
      setSaveError(null);
      setStatus("saving");

      const result = await updateIssue({
        environmentId,
        input: { ...reference, body: nextBody },
      });

      if (result._tag === "Failure") {
        const detail = readableFailure(
          squashAtomCommandFailure(result),
          m(msg("The tracker refused the description update.")),
        );
        setSaveError(detail);
        setStatus("error");
        toastManager.add({
          type: "error",
          title: m(msg("Could not save description")),
          description: detail,
        });
        break;
      }

      lastSyncedBodyRef.current = nextBody;
      setRemoteConflictBody(null);
      refreshIssueLists(environmentId);

      if (latestDraftRef.current === nextBody) {
        dirtyRef.current = false;
        setStatus("saved");
        if (savedBadgeTimerRef.current !== null) clearTimeout(savedBadgeTimerRef.current);
        savedBadgeTimerRef.current = setTimeout(() => {
          if (!dirtyRef.current && !inFlightSaveRef.current) {
            setStatus("idle");
          }
        }, SAVED_BADGE_DURATION_MS);
        if (!queuedSaveRef.current) break;
      }
    }
    inFlightSaveRef.current = false;
  });

  const scheduleAutosave = useStableCallback((nextBody: string) => {
    latestDraftRef.current = nextBody;
    if (nextBody === lastSyncedBodyRef.current) {
      dirtyRef.current = false;
      clearAutosaveTimer();
      setStatus("idle");
      return;
    }
    dirtyRef.current = true;
    setStatus("dirty");
    clearAutosaveTimer();
    autosaveTimerRef.current = setTimeout(() => {
      void flushSave();
    }, AUTOSAVE_DEBOUNCE_MS);
  });

  const handleUploadImageFiles = useStableCallback(
    async (ed: Editor, files: ReadonlyArray<File>) => {
      if (!editable || !canUploadMedia || files.length === 0) return;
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

        nextUploadSequence += 1;
        const uploadId = `upload-${nextUploadSequence}`;
        const previewUrl = URL.createObjectURL(file);
        const alt = defaultImageAlt(file.name);
        const mimeType = resolveImageMimeType(file);
        activeUploadCountRef.current += 1;

        ed.chain()
          .focus()
          .insertContent({
            type: "image",
            attrs: { src: previewUrl, alt, uploading: true, uploadId },
          })
          .run();

        let dataBase64: string;
        try {
          dataBase64 = await readFileAsBase64(file);
        } catch {
          activeUploadCountRef.current = Math.max(0, activeUploadCountRef.current - 1);
          URL.revokeObjectURL(previewUrl);
          removeUploadingImageNode(ed, uploadId);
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
            ...(resolvedMediaScopeRef.host === undefined
              ? {}
              : { host: resolvedMediaScopeRef.host }),
            scope: resolvedMediaScopeRef.scope,
            fileName: file.name || "image.png",
            mimeType,
            dataBase64,
          },
        });

        activeUploadCountRef.current = Math.max(0, activeUploadCountRef.current - 1);
        URL.revokeObjectURL(previewUrl);

        if (result._tag === "Failure") {
          removeUploadingImageNode(ed, uploadId);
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

        finalizeUploadingImageNode(ed, uploadId, result.value.assetUrl);
        const nextMd = tiptapDocToMarkdown(ed.getJSON());
        latestDraftRef.current = nextMd;
        dirtyRef.current = true;
        void flushSave();
      }
    },
  );

  const handleUploadRawImageFiles = useStableCallback(async (files: ReadonlyArray<File>) => {
    if (!editable || !canUploadMedia || files.length === 0) return;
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

      activeUploadCountRef.current += 1;
      let dataBase64: string;
      try {
        dataBase64 = await readFileAsBase64(file);
      } catch {
        activeUploadCountRef.current = Math.max(0, activeUploadCountRef.current - 1);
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
      activeUploadCountRef.current = Math.max(0, activeUploadCountRef.current - 1);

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
      const textarea = rawTextareaRef.current;
      const current = latestDraftRef.current;
      const start = textarea?.selectionStart ?? current.length;
      const end = textarea?.selectionEnd ?? start;
      const prefix = start > 0 && !current.slice(0, start).endsWith("\n") ? "\n\n" : "";
      const suffix = end < current.length && !current.slice(end).startsWith("\n") ? "\n\n" : "";
      const next = `${current.slice(0, start)}${prefix}${snippet}${suffix}${current.slice(end)}`;
      setRawDraft(next);
      latestDraftRef.current = next;
      dirtyRef.current = true;
      void flushSave();
    }
  });

  const openImagePicker = useStableCallback(() => {
    fileInputRef.current?.click();
  });

  const applySlashCommand = useStableCallback((ed: Editor, item: SlashCommandItem) => {
    const current = triggerRef.current;
    if (current && current.kind === "slash") {
      ed.chain().focus().deleteRange({ from: current.from, to: current.to }).run();
    }
    setTrigger(null);
    setMenuIndex(0);
    item.run(ed, openImagePicker);
  });

  const applyMentionOption = useStableCallback((ed: Editor, option: MentionOption) => {
    const current = triggerRef.current;
    if (!current) return;
    const chain = ed.chain().focus().deleteRange({ from: current.from, to: current.to });
    if (option.insertLink) {
      chain
        .insertContent([
          {
            type: "text",
            text: option.insertLink.label,
            marks: [{ type: "link", attrs: { href: option.insertLink.href } }],
          },
          { type: "text", text: " " },
        ])
        .run();
    } else if (option.insertText) {
      chain.insertContent(option.insertText).run();
    }
    setTrigger(null);
    setMenuIndex(0);
  });

  const syncFloatingChrome = useStableCallback((ed: Editor) => {
    if (!editable || !ed.isFocused) {
      setTrigger(null);
      if (!linkEditorOpen) setBubblePos(null);
      setTableBarPos(null);
      return;
    }

    const nextTrigger = detectTriggerAtSelection(ed);
    setTrigger(nextTrigger);
    if (nextTrigger) {
      setBubblePos(null);
      setLinkEditorOpen(false);
      setMenuIndex(0);
    } else {
      const { selection } = ed.state;
      const inCodeBlock = ed.isActive("codeBlock");
      if (!selection.empty && !inCodeBlock) {
        try {
          const fromCoords = ed.view.coordsAtPos(selection.from);
          const toCoords = ed.view.coordsAtPos(selection.to);
          const centerX = (fromCoords.left + toCoords.right) / 2;
          const topY = Math.min(fromCoords.top, toCoords.top) - 44;
          setBubblePos({
            top: Math.max(12, topY),
            left: Math.max(150, Math.min(centerX, window.innerWidth - 150)),
          });
        } catch {
          setBubblePos(null);
        }
      } else if (!linkEditorOpen) {
        setBubblePos(null);
      }
    }

    // Contextual table controls when caret is inside a table
    if (ed.isActive("table")) {
      const domAtPos = ed.view.domAtPos(ed.state.selection.from).node;
      const element = domAtPos instanceof HTMLElement ? domAtPos : domAtPos.parentElement;
      const tableEl = element?.closest("table");
      if (tableEl) {
        const rect = tableEl.getBoundingClientRect();
        setTableBarPos({
          top: Math.max(12, rect.top - 32),
          left: clampPopoverX(rect.left, 260),
        });
      } else {
        setTableBarPos(null);
      }
    } else {
      setTableBarPos(null);
    }
  });

  const editor = useEditor({
    editable,
    content: markdownToTiptapDoc(body),
    onCreate: ({ editor: created }) => {
      editorRef.current = created;
    },
    onDestroy: () => {
      editorRef.current = null;
    },
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: false,
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        listItem: { HTMLAttributes: {} },
      }),
      IssueCodeBlockExtension,
      composerCodeBlockHighlight({
        resolveTheme: () =>
          resolveDiffThemeName(
            document.documentElement.classList.contains("dark") ? "dark" : "light",
          ),
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: {
          rel: "noopener noreferrer",
          target: "_blank",
        },
      }),
      TaskList,
      IssueTaskItemExtension,
      TableKit.configure({
        table: { resizable: false },
      }),
      IssueImageExtension,
      Placeholder.configure({
        placeholder: editable
          ? gt`Add description… Type / for commands`
          : gt`No description provided.`,
      }),
    ],
    editorProps: {
      attributes: {
        class: "issue-rich-editor focus:outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": gt`Issue description`,
      },
      handleKeyDown: (_view, event): boolean => {
        const currentEditor = editorRef.current;
        if (!currentEditor) return false;
        const activeTrigger = triggerRef.current;

        // Cmd/Ctrl+S -> immediate save flush
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void flushSave(true);
          return true;
        }

        // Cmd/Ctrl+K -> open link popover
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          try {
            const coords = currentEditor.view.coordsAtPos(currentEditor.state.selection.from);
            setTrigger(null);
            setBubblePos({
              top: Math.max(12, coords.top - 44),
              left: Math.max(170, Math.min(coords.left, window.innerWidth - 170)),
            });
            setLinkEditorOpen(true);
          } catch {
            // Ignore positioning failure on detached selection.
          }
          return true;
        }

        // Tab / Shift-Tab inside bullet/ordered lists
        if (
          event.key === "Tab" &&
          !activeTrigger &&
          !currentEditor.isActive("codeBlock") &&
          !currentEditor.isActive("table")
        ) {
          if (currentEditor.isActive("listItem")) {
            event.preventDefault();
            return event.shiftKey
              ? currentEditor.commands.liftListItem("listItem")
              : currentEditor.commands.sinkListItem("listItem");
          }
        }

        if (!activeTrigger) return false;

        const listLength =
          activeTrigger.kind === "slash"
            ? slashItemsRef.current.length
            : mentionOptionsRef.current.length;

        if (event.key === "Escape") {
          event.preventDefault();
          setTrigger(null);
          return true;
        }
        if (event.key === "ArrowDown" && listLength > 0) {
          event.preventDefault();
          setMenuIndex((idx) => (idx + 1) % listLength);
          return true;
        }
        if (event.key === "ArrowUp" && listLength > 0) {
          event.preventDefault();
          setMenuIndex((idx) => (idx - 1 + listLength) % listLength);
          return true;
        }
        if ((event.key === "Enter" || event.key === "Tab") && listLength > 0) {
          event.preventDefault();
          const idx = Math.min(menuIndexRef.current, listLength - 1);
          if (activeTrigger.kind === "slash") {
            const chosen = slashItemsRef.current[idx];
            if (chosen) applySlashCommand(currentEditor, chosen);
          } else {
            const chosen = mentionOptionsRef.current[idx];
            if (chosen) applyMentionOption(currentEditor, chosen);
          }
          return true;
        }
        return false;
      },
      handleClick: (_view, _pos, event): boolean => {
        const target = event.target;
        if (target instanceof HTMLElement) {
          const anchor = target.closest("a");
          if (anchor?.href && (event.metaKey || event.ctrlKey || !editable)) {
            event.preventDefault();
            window.open(anchor.href, "_blank", "noopener,noreferrer");
            return true;
          }
        }
        return false;
      },
      handlePaste: (_view, event): boolean => {
        const currentEditor = editorRef.current;
        if (!currentEditor || !editable) return false;
        const clipboard = event.clipboardData;
        if (!clipboard) return false;

        // 1. Pasted image files -> upload directly to Linear!
        const imageFiles = extractImageFiles(clipboard);
        if (imageFiles.length > 0 && canUploadMedia) {
          event.preventDefault();
          event.stopPropagation();
          void handleUploadImageFiles(currentEditor, imageFiles);
          return true;
        }

        // 2. Plain text containing structured Markdown (not inside a code block) -> rich nodes!
        const html = clipboard.getData("text/html");
        const plain = clipboard.getData("text/plain");
        if (
          !html &&
          plain &&
          !currentEditor.isActive("codeBlock") &&
          looksLikeStructuredMarkdown(plain)
        ) {
          event.preventDefault();
          const parsed = markdownToTiptapDoc(plain);
          const blocks = parsed.content ?? [];
          if (blocks.length === 1 && blocks[0]?.type === "paragraph" && blocks[0].content) {
            currentEditor.chain().focus().insertContent(blocks[0].content).run();
          } else if (blocks.length > 0) {
            currentEditor.chain().focus().insertContent(blocks).run();
          }
          return true;
        }
        return false;
      },
      handleDrop: (_view, event): boolean => {
        const currentEditor = editorRef.current;
        if (!currentEditor || !editable || !canUploadMedia) return false;
        const files = extractImageFiles(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        event.stopPropagation();
        setFileDropActive(false);
        void handleUploadImageFiles(currentEditor, files);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (applyingRemoteRef.current) return;
      const nextMd = tiptapDocToMarkdown(ed.getJSON());
      scheduleAutosave(nextMd);
      syncFloatingChrome(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      syncFloatingChrome(ed);
    },
    onFocus: ({ editor: ed }) => {
      syncFloatingChrome(ed);
    },
    onBlur: ({ event }) => {
      const related = event.relatedTarget;
      if (
        related instanceof HTMLElement &&
        (containerRef.current?.contains(related) ||
          related.closest("[data-issue-editor-popover]") !== null)
      ) {
        return;
      }
      setTrigger(null);
      setBubblePos(null);
      setLinkEditorOpen(false);
      setTableBarPos(null);
      if (dirtyRef.current) {
        void flushSave();
      }
    },
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirror editable prop into external ProseMirror instance
  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  }, [editor, editable]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconcile remote tracker body updates with ProseMirror state
  useEffect(() => {
    if (body === lastPropBodyRef.current) return;
    lastPropBodyRef.current = body;
    if (body === lastSyncedBodyRef.current) return;
    if (dirtyRef.current || inFlightSaveRef.current) {
      setRemoteConflictBody(body);
      return;
    }
    lastSyncedBodyRef.current = body;
    latestDraftRef.current = body;
    setRawDraft(body);
    setRemoteConflictBody(null);
    if (editor && !rawMode) {
      const currentMd = tiptapDocToMarkdown(editor.getJSON());
      if (currentMd !== body) {
        applyingRemoteRef.current = true;
        editor.commands.setContent(markdownToTiptapDoc(body), { emitUpdate: false });
        applyingRemoteRef.current = false;
      }
    }
  }, [body, editor, rawMode]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flush pending autosave timers on unmount
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current !== null) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      if (savedBadgeTimerRef.current !== null) clearTimeout(savedBadgeTimerRef.current);
      if (dirtyRef.current) {
        void flushSave();
      }
    };
  }, [flushSave]);

  const handleToggleRaw = () => {
    if (!rawMode) {
      const current = editor ? tiptapDocToMarkdown(editor.getJSON()) : latestDraftRef.current;
      setRawDraft(current);
      setTrigger(null);
      setBubblePos(null);
      setLinkEditorOpen(false);
      setTableBarPos(null);
    } else if (editor) {
      applyingRemoteRef.current = true;
      editor.commands.setContent(markdownToTiptapDoc(rawDraft), { emitUpdate: false });
      applyingRemoteRef.current = false;
    }
    onToggleRawMode();
  };

  const acceptRemoteVersion = () => {
    if (remoteConflictBody === null) return;
    clearAutosaveTimer();
    dirtyRef.current = false;
    lastSyncedBodyRef.current = remoteConflictBody;
    latestDraftRef.current = remoteConflictBody;
    setRawDraft(remoteConflictBody);
    setRemoteConflictBody(null);
    setStatus("idle");
    if (editor) {
      applyingRemoteRef.current = true;
      editor.commands.setContent(markdownToTiptapDoc(remoteConflictBody), { emitUpdate: false });
      applyingRemoteRef.current = false;
    }
  };

  const keepLocalVersion = () => {
    setRemoteConflictBody(null);
    void flushSave(true);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    if (rawMode) {
      void handleUploadRawImageFiles(files);
    } else if (editor) {
      void handleUploadImageFiles(editor, files);
    }
  };

  // Top-level block hover detection for Linear/Notion drag handle + quick insert button
  const handleCanvasMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!editable || rawMode || !editor || draggingBlockIndex !== null) return;
    const container = containerRef.current;
    const prose = container?.querySelector<HTMLElement>(".ProseMirror");
    if (!container || !prose) return;
    const children = Array.from(prose.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    );
    const containerRect = container.getBoundingClientRect();
    let matched: HoveredBlock | null = null;
    for (let i = 0; i < children.length; i++) {
      const rect = children[i]!.getBoundingClientRect();
      if (event.clientY >= rect.top - 4 && event.clientY <= rect.bottom + 4) {
        matched = { index: i, top: rect.top - containerRect.top };
        break;
      }
    }
    setHoveredBlock((prev) =>
      prev?.index === matched?.index && prev?.top === matched?.top ? prev : matched,
    );
  };

  const handleBlockDragStart = (event: ReactDragEvent<HTMLButtonElement>) => {
    if (hoveredBlock === null) return;
    setDraggingBlockIndex(hoveredBlock.index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-t3-issue-block", String(hoveredBlock.index));
  };

  const handleCanvasDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes("Files") && canUploadMedia && editable) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      setFileDropActive(true);
      return;
    }
    if (draggingBlockIndex === null || !containerRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const prose = containerRef.current.querySelector<HTMLElement>(".ProseMirror");
    if (!prose) return;
    const children = Array.from(prose.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    );
    const containerRect = containerRef.current.getBoundingClientRect();
    let insertBeforeIndex = children.length;
    let lineTop =
      children.length > 0
        ? children[children.length - 1]!.getBoundingClientRect().bottom - containerRect.top
        : 0;
    for (let i = 0; i < children.length; i++) {
      const rect = children[i]!.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (event.clientY < midY) {
        insertBeforeIndex = i;
        lineTop = rect.top - containerRect.top;
        break;
      }
    }
    setDragTarget({ insertBeforeIndex, lineTop });
  };

  const handleCanvasDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    setFileDropActive(false);
    if (draggingBlockIndex === null) {
      if (!canUploadMedia || !editable || !editor) return;
      const files = extractImageFiles(event.dataTransfer);
      if (files.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void handleUploadImageFiles(editor, files);
      return;
    }
    if (!editor) return;
    event.preventDefault();
    const fromIndex = draggingBlockIndex;
    const targetIndex = dragTarget?.insertBeforeIndex;
    setDraggingBlockIndex(null);
    setDragTarget(null);
    if (targetIndex !== undefined) {
      moveTopLevelBlock(editor, fromIndex, targetIndex);
    }
  };

  const handleRawPaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    if (!editable || !canUploadMedia) return;
    const files = extractImageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void handleUploadRawImageFiles(files);
  };

  const handleRawDragOver = (event: ReactDragEvent<HTMLTextAreaElement>) => {
    if (!editable || !canUploadMedia || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setFileDropActive(true);
  };

  const handleRawDrop = (event: ReactDragEvent<HTMLTextAreaElement>) => {
    setFileDropActive(false);
    if (!editable || !canUploadMedia) return;
    const files = extractImageFiles(event.dataTransfer);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void handleUploadRawImageFiles(files);
  };

  const insertSlashBlockAfterHovered = () => {
    if (!editor || hoveredBlock === null) return;
    const doc = editor.state.doc;
    if (hoveredBlock.index >= doc.childCount) return;
    let offset = 0;
    for (let i = 0; i <= hoveredBlock.index; i++) {
      offset += doc.child(i).nodeSize;
    }
    const hoveredNode = doc.child(hoveredBlock.index);
    const isHoveredEmptyPara =
      hoveredNode.type.name === "paragraph" && hoveredNode.content.size === 0;
    if (isHoveredEmptyPara) {
      const start = offset - hoveredNode.nodeSize + 1;
      editor.chain().focus(start).insertContent("/").run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt(offset, { type: "paragraph", content: [{ type: "text", text: "/" }] })
        .run();
    }
  };

  const syncMentionOptions = useStableCallback((options: ReadonlyArray<MentionOption>) => {
    mentionOptionsRef.current = options;
  });

  const scopeRef = {
    projectId: reference.projectId,
    tracker: reference.tracker,
    ...(reference.host === undefined ? {} : { host: reference.host }),
    scope: reference.scope,
  };

  const triggerPosition = trigger
    ? {
        top: clampPopoverY(trigger.coords.bottom + 6, trigger.coords.top - 6, 260),
        left: clampPopoverX(trigger.coords.left, trigger.kind === "slash" ? 256 : 288),
      }
    : null;

  return (
    <IssueImageEditorContext.Provider
      value={{ environmentId: resolvedMediaEnvId, scopeRef: resolvedMediaScopeRef, editable }}
    >
      <div className="flex flex-col gap-2">
        {/* Status & mode micro-bar */}
        {editable ? (
          <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <div className="flex min-h-4 items-center gap-1.5">
              {saveStatus === "saving" ? (
                <span className="inline-flex items-center gap-1">
                  <LoaderCircleIcon aria-hidden className="size-3 animate-spin" />
                  <T>Saving…</T>
                </span>
              ) : saveStatus === "saved" ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckIcon aria-hidden className="size-3" />
                  <T>Saved</T>
                </span>
              ) : saveStatus === "dirty" ? (
                <span>
                  <T>Unsaved changes</T>
                </span>
              ) : saveStatus === "error" ? (
                <span className="inline-flex items-center gap-1.5 text-destructive">
                  <AlertCircleIcon aria-hidden className="size-3 shrink-0" />
                  <span className="truncate">{saveError ?? gt`Save failed`}</span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-foreground"
                    onClick={() => void flushSave(true)}
                  >
                    <RefreshCwIcon aria-hidden className="size-2.5" />
                    <T>Retry</T>
                  </button>
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              {saveStatus === "dirty" ? (
                <Button size="xs" variant="ghost" onClick={() => void flushSave(true)}>
                  <T>Save</T>
                </Button>
              ) : null}
              {canUploadMedia ? (
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={gt`Add image`}
                  onClick={openImagePicker}
                >
                  <ImagePlusIcon aria-hidden className="size-3" />
                  <T>Image</T>
                </Button>
              ) : null}
              <Button
                size="xs"
                variant={rawMode ? "secondary" : "ghost"}
                aria-label={rawMode ? gt`Switch to rich editor` : gt`Switch to raw Markdown`}
                onClick={handleToggleRaw}
              >
                <Code2Icon aria-hidden className="size-3" />
                {rawMode ? <T>Rich</T> : <T>Markdown</T>}
              </Button>
            </div>
          </div>
        ) : null}

        {remoteConflictBody !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning-surface px-2.5 py-1.5 text-xs">
            <span className="text-foreground">
              <T>This description changed remotely while you were editing.</T>
            </span>
            <div className="flex items-center gap-1.5">
              <Button size="xs" variant="outline" onClick={acceptRemoteVersion}>
                <T>Reload remote</T>
              </Button>
              <Button size="xs" variant="default" onClick={keepLocalVersion}>
                <T>Keep mine</T>
              </Button>
            </div>
          </div>
        ) : null}

        {rawMode ? (
          <textarea
            ref={rawTextareaRef}
            value={rawDraft}
            aria-label={gt`Raw Markdown description`}
            placeholder={gt`Write Markdown…`}
            rows={10}
            className={cn(
              "min-h-40 w-full resize-y rounded-lg border border-border/70 bg-background/60 p-3 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-ring",
              fileDropActive && "ring-2 ring-ring/70",
            )}
            onChange={(event) => {
              const next = event.target.value;
              setRawDraft(next);
              scheduleAutosave(next);
            }}
            onPaste={handleRawPaste}
            onDragOver={handleRawDragOver}
            onDragLeave={() => setFileDropActive(false)}
            onDrop={handleRawDrop}
            onBlur={() => {
              if (dirtyRef.current) void flushSave();
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                event.preventDefault();
                void flushSave(true);
              }
            }}
          />
        ) : (
          <div
            ref={containerRef}
            className={cn(
              "relative rounded-lg transition-colors",
              editable && "pl-7",
              fileDropActive && "bg-accent/30 ring-2 ring-ring/70",
            )}
            onMouseMove={handleCanvasMouseMove}
            onMouseLeave={() => {
              if (draggingBlockIndex === null) setHoveredBlock(null);
            }}
            onDragOver={handleCanvasDragOver}
            onDragLeave={(event) => {
              if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
                setFileDropActive(false);
                setDragTarget(null);
              }
            }}
            onDrop={handleCanvasDrop}
          >
            {/* Left-gutter drag handle & quick-insert + button */}
            {editable && hoveredBlock !== null ? (
              <div
                className="absolute left-0 z-10 flex items-center gap-0.5"
                style={{ top: hoveredBlock.top + 2 }}
              >
                <button
                  type="button"
                  aria-label={gt`Insert block`}
                  className="flex size-5 items-center justify-center rounded text-muted-foreground/60 hover:bg-accent hover:text-foreground"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={insertSlashBlockAfterHovered}
                >
                  <PlusIcon aria-hidden className="size-3" />
                </button>
                <button
                  type="button"
                  draggable
                  aria-label={gt`Drag to reorder block`}
                  className="flex size-5 cursor-grab items-center justify-center rounded text-muted-foreground/60 hover:bg-accent hover:text-foreground active:cursor-grabbing"
                  onDragStart={handleBlockDragStart}
                  onDragEnd={() => {
                    setDraggingBlockIndex(null);
                    setDragTarget(null);
                  }}
                >
                  <GripVerticalIcon aria-hidden className="size-3" />
                </button>
              </div>
            ) : null}

            {/* Horizontal drop line while dragging a block */}
            {dragTarget !== null ? (
              <div
                aria-hidden
                className="pointer-events-none absolute right-0 left-7 z-20 h-0.5 rounded-full bg-ring"
                style={{ top: dragTarget.lineTop }}
              />
            ) : null}

            <EditorContent editor={editor} />
          </div>
        )}

        {/* Hidden file input for /image slash command */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFileInputChange}
        />

        {/* Slash command menu */}
        {editor && trigger?.kind === "slash" && triggerPosition ? (
          <IssueSlashMenu
            items={slashItems}
            selectedIndex={Math.min(menuIndex, Math.max(0, slashItems.length - 1))}
            position={triggerPosition}
            onHoverIndex={setMenuIndex}
            onSelect={(item) => applySlashCommand(editor, item)}
          />
        ) : null}

        {/* @ mention & # issue reference menu */}
        {editor && (trigger?.kind === "mention" || trigger?.kind === "issue") && triggerPosition ? (
          <IssueMentionMenu
            kind={trigger.kind}
            environmentId={environmentId}
            scopeRef={scopeRef}
            query={trigger.query}
            selectedIndex={menuIndex}
            position={triggerPosition}
            onOptionsChange={syncMentionOptions}
            onHoverIndex={setMenuIndex}
            onSelect={(option) => applyMentionOption(editor, option)}
          />
        ) : null}

        {/* Floating selection bubble toolbar */}
        {editor && bubblePos && editable && !rawMode ? (
          <IssueSelectionBubbleToolbar
            editor={editor}
            position={bubblePos}
            linkEditorOpen={linkEditorOpen}
            onOpenLinkEditor={() => setLinkEditorOpen(true)}
            onCloseLinkEditor={() => setLinkEditorOpen(false)}
          />
        ) : null}

        {/* Contextual table controls */}
        {editor && tableBarPos && editable && !rawMode ? (
          <IssueTableToolbar editor={editor} position={tableBarPos} />
        ) : null}
      </div>
    </IssueImageEditorContext.Provider>
  );
}

function removeUploadingImageNode(editor: Editor, uploadId: string): void {
  const { doc } = editor.state;
  let foundPos: number | null = null;
  let foundSize = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === "image" && node.attrs.uploadId === uploadId) {
      foundPos = pos;
      foundSize = node.nodeSize;
      return false;
    }
    return true;
  });
  if (foundPos !== null) {
    editor.view.dispatch(editor.state.tr.delete(foundPos, foundPos + foundSize));
  }
}

function finalizeUploadingImageNode(editor: Editor, uploadId: string, assetUrl: string): void {
  const { doc } = editor.state;
  const matches: Array<{ pos: number; attrs: Record<string, unknown> }> = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "image" && node.attrs.uploadId === uploadId) {
      matches.push({ pos, attrs: node.attrs as Record<string, unknown> });
      return false;
    }
    return true;
  });
  const found = matches[0];
  if (found) {
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(found.pos, undefined, {
        ...found.attrs,
        src: assetUrl,
        uploading: false,
        uploadId: null,
      }),
    );
  }
}
