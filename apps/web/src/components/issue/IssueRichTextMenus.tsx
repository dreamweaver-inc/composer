import type { EnvironmentId, IssueScopeRef } from "@t3tools/contracts";
import type { Editor } from "@tiptap/core";
import { msg, useGT, useMessages } from "gt-react";
import {
  BoldIcon,
  CheckSquareIcon,
  Code2Icon,
  CodeIcon,
  Columns3Icon,
  ExternalLinkIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImagePlusIcon,
  ItalicIcon,
  Link2Icon,
  Link2OffIcon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  PilcrowIcon,
  QuoteIcon,
  RemoveFormattingIcon,
  Rows3Icon,
  StrikethroughIcon,
  TableIcon,
  Trash2Icon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { cn } from "~/lib/utils";
import { issueEnvironment } from "~/state/issues";
import { useEnvironmentQuery } from "~/state/query";

export interface TriggerQueryState {
  readonly kind: "slash" | "mention" | "issue";
  readonly from: number;
  readonly to: number;
  readonly query: string;
  readonly coords: { readonly top: number; readonly bottom: number; readonly left: number };
}

export interface SelectionBubbleState {
  readonly top: number;
  readonly left: number;
  readonly inTable: boolean;
  readonly tableTop?: number;
  readonly tableLeft?: number;
}

export interface SlashCommandItem {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly keywords: readonly string[];
  readonly shortcut?: string;
  readonly Icon: LucideIcon;
  readonly run: (editor: Editor, onPickImage: () => void) => void;
}

const SLASH_COMMAND_DEFS = [
  {
    id: "text",
    label: msg("Text"),
    description: msg("Plain paragraph"),
    keywords: ["paragraph", "p", "plain", "text"],
    Icon: PilcrowIcon,
    run: (editor: Editor) => {
      editor.chain().focus().setParagraph().run();
    },
  },
  {
    id: "h1",
    label: msg("Heading 1"),
    description: msg("Large section heading"),
    keywords: ["h1", "heading", "title", "#"],
    shortcut: "#",
    Icon: Heading1Icon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleHeading({ level: 1 }).run();
    },
  },
  {
    id: "h2",
    label: msg("Heading 2"),
    description: msg("Medium section heading"),
    keywords: ["h2", "heading", "subtitle", "##"],
    shortcut: "##",
    Icon: Heading2Icon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleHeading({ level: 2 }).run();
    },
  },
  {
    id: "h3",
    label: msg("Heading 3"),
    description: msg("Small section heading"),
    keywords: ["h3", "heading", "###"],
    shortcut: "###",
    Icon: Heading3Icon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleHeading({ level: 3 }).run();
    },
  },
  {
    id: "todo",
    label: msg("Checklist"),
    description: msg("Interactive to-do list"),
    keywords: ["todo", "task", "checkbox", "check", "[]"],
    shortcut: "[]",
    Icon: CheckSquareIcon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleTaskList().run();
    },
  },
  {
    id: "bullet",
    label: msg("Bulleted list"),
    description: msg("Simple bullet list"),
    keywords: ["ul", "bullet", "list", "-"],
    shortcut: "-",
    Icon: ListIcon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleBulletList().run();
    },
  },
  {
    id: "numbered",
    label: msg("Numbered list"),
    description: msg("Ordered list"),
    keywords: ["ol", "ordered", "number", "list", "1."],
    shortcut: "1.",
    Icon: ListOrderedIcon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleOrderedList().run();
    },
  },
  {
    id: "code",
    label: msg("Code block"),
    description: msg("Syntax-highlighted snippet"),
    keywords: ["code", "fence", "snippet", "```"],
    shortcut: "```",
    Icon: Code2Icon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleCodeBlock().run();
    },
  },
  {
    id: "quote",
    label: msg("Quote"),
    description: msg("Callout or blockquote"),
    keywords: ["blockquote", "quote", "callout", ">"],
    shortcut: ">",
    Icon: QuoteIcon,
    run: (editor: Editor) => {
      editor.chain().focus().toggleBlockquote().run();
    },
  },
  {
    id: "table",
    label: msg("Table"),
    description: msg("Insert a 3×3 markdown table"),
    keywords: ["table", "grid", "columns", "rows"],
    Icon: TableIcon,
    run: (editor: Editor) => {
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    },
  },
  {
    id: "divider",
    label: msg("Divider"),
    description: msg("Horizontal rule"),
    keywords: ["hr", "divider", "line", "rule", "---"],
    shortcut: "---",
    Icon: MinusIcon,
    run: (editor: Editor) => {
      editor.chain().focus().setHorizontalRule().run();
    },
  },
  {
    id: "image",
    label: msg("Image"),
    description: msg("Upload and embed an image"),
    keywords: ["image", "img", "photo", "screenshot", "upload"],
    Icon: ImagePlusIcon,
    run: (_editor: Editor, onPickImage: () => void) => {
      onPickImage();
    },
  },
] as const;

function filterSlashCommands(
  query: string,
  canUploadImage: boolean,
  resolve: (key: string) => string,
): SlashCommandItem[] {
  const needle = query.trim().toLowerCase();
  const items: SlashCommandItem[] = [];
  for (const def of SLASH_COMMAND_DEFS) {
    if (def.id === "image" && !canUploadImage) continue;
    const label = resolve(def.label);
    const description = resolve(def.description);
    if (
      needle.length === 0 ||
      label.toLowerCase().includes(needle) ||
      description.toLowerCase().includes(needle) ||
      def.keywords.some((kw) => kw.includes(needle))
    ) {
      items.push({
        id: def.id,
        label,
        description,
        keywords: def.keywords,
        ...("shortcut" in def ? { shortcut: def.shortcut } : {}),
        Icon: def.Icon,
        run: def.run,
      });
    }
  }
  return items;
}

/**
 * Inspects the text immediately before the caret for `/`, `@`, or `#` triggers.
 * Only activates outside code blocks and inline code.
 */
export function detectTriggerAtSelection(editor: Editor): TriggerQueryState | null {
  const { state, view } = editor;
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.spec.code) return null;
  if ($from.marks().some((mark) => mark.type.name === "code")) return null;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  const match = /(?:^|[\s(])([/@#])([^\s/@#]*)$/.exec(textBefore);
  if (!match) return null;

  const triggerChar = match[1]!;
  const query = match[2] ?? "";
  const triggerLen = 1 + query.length;
  const from = selection.from - triggerLen;
  const to = selection.from;

  const kind: TriggerQueryState["kind"] =
    triggerChar === "/" ? "slash" : triggerChar === "@" ? "mention" : "issue";

  // Require slash to be at start of a line or after whitespace; ignore URLs like https://
  if (kind === "slash") {
    const beforeTrigger = textBefore.slice(0, textBefore.length - triggerLen);
    if (beforeTrigger.endsWith(":") || beforeTrigger.endsWith("/")) return null;
  }

  try {
    const coords = view.coordsAtPos(from);
    return {
      kind,
      from,
      to,
      query,
      coords: { top: coords.top, bottom: coords.bottom, left: coords.left },
    };
  } catch {
    return null;
  }
}

export function IssueSlashMenu({
  items,
  selectedIndex,
  position,
  onHoverIndex,
  onSelect,
}: {
  readonly items: ReadonlyArray<SlashCommandItem>;
  readonly selectedIndex: number;
  readonly position: { readonly top: number; readonly left: number };
  readonly onHoverIndex: (index: number) => void;
  readonly onSelect: (item: SlashCommandItem) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="listbox"
      aria-label={gt`Insert block`}
      data-issue-editor-popover
      className="fixed z-50 w-64 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      style={{ top: position.top, left: position.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {items.length === 0 ? (
        <div className="px-2.5 py-2 text-xs text-muted-foreground">{gt`No matching blocks`}</div>
      ) : (
        <div className="max-h-64 overflow-y-auto">
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={index === selectedIndex}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                index === selectedIndex
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground hover:bg-accent/60",
              )}
              onMouseEnter={() => onHoverIndex(index)}
              onClick={() => onSelect(item)}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded border border-border/70 bg-background/70 text-muted-foreground">
                <item.Icon aria-hidden className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.label}</span>
                <span className="block truncate text-2xs text-muted-foreground">
                  {item.description}
                </span>
              </span>
              {item.shortcut ? (
                <kbd className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-3xs text-muted-foreground">
                  {item.shortcut}
                </kbd>
              ) : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface MentionOption {
  readonly key: string;
  readonly label: string;
  readonly secondary?: string | null;
  readonly avatarUrl?: string | null;
  readonly insertText?: string;
  readonly insertLink?: { readonly label: string; readonly href: string };
}

export function IssueMentionMenu({
  kind,
  environmentId,
  scopeRef,
  query,
  selectedIndex,
  position,
  onOptionsChange,
  onHoverIndex,
  onSelect,
}: {
  readonly kind: "mention" | "issue";
  readonly environmentId: EnvironmentId;
  readonly scopeRef: IssueScopeRef;
  readonly query: string;
  readonly selectedIndex: number;
  readonly position: { readonly top: number; readonly left: number };
  readonly onOptionsChange: (options: ReadonlyArray<MentionOption>) => void;
  readonly onHoverIndex: (index: number) => void;
  readonly onSelect: (option: MentionOption) => void;
}) {
  const gt = useGT();
  const candidatesQuery = useEnvironmentQuery(
    kind === "mention" ? issueEnvironment.candidates({ environmentId, input: scopeRef }) : null,
  );
  const issuesQuery = useEnvironmentQuery(
    kind === "issue"
      ? issueEnvironment.list({
          environmentId,
          input: {
            projectId: scopeRef.projectId,
            state: "all",
            limit: 25,
            ...(query.trim().length > 0 ? { query: query.trim() } : {}),
          },
        })
      : null,
  );

  const needle = query.trim().toLowerCase();
  const options: MentionOption[] =
    kind === "mention"
      ? (candidatesQuery.data?.assignees ?? [])
          .filter(
            (person) =>
              needle.length === 0 ||
              person.login.toLowerCase().includes(needle) ||
              (person.name ?? "").toLowerCase().includes(needle),
          )
          .slice(0, 8)
          .map((person) => ({
            key: person.id,
            label: person.name || person.login,
            secondary: `@${person.login}`,
            avatarUrl: person.avatarUrl,
            insertText: `@${person.login} `,
          }))
      : (issuesQuery.data?.entries ?? [])
          .filter(
            (entry) =>
              entry.tracker === scopeRef.tracker &&
              (needle.length === 0 ||
                entry.displayKey.toLowerCase().includes(needle) ||
                entry.title.toLowerCase().includes(needle)),
          )
          .slice(0, 8)
          .map((entry) => ({
            key: `${entry.scope}:${entry.key}`,
            label: entry.displayKey,
            secondary: entry.title,
            insertLink: { label: entry.displayKey, href: entry.url },
          }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sync filtered mention options to ProseMirror keyboard handler ref
  useEffect(() => {
    onOptionsChange(options);
  }, [options, onOptionsChange]);

  const isPending =
    kind === "mention"
      ? candidatesQuery.isPending && candidatesQuery.data === null
      : issuesQuery.isPending && issuesQuery.data === null;

  return (
    <div
      role="listbox"
      aria-label={kind === "mention" ? gt`Mention person` : gt`Reference issue`}
      data-issue-editor-popover
      className="fixed z-50 w-72 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      style={{ top: position.top, left: position.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {isPending ? (
        <div className="px-2.5 py-2 text-xs text-muted-foreground">{gt`Loading…`}</div>
      ) : options.length === 0 ? (
        <div className="px-2.5 py-2 text-xs text-muted-foreground">
          {kind === "mention" ? gt`No matching people` : gt`No matching issues`}
        </div>
      ) : (
        <div className="max-h-56 overflow-y-auto">
          {options.map((option, index) => (
            <button
              key={option.key}
              type="button"
              role="option"
              aria-selected={index === selectedIndex}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                index === selectedIndex
                  ? "bg-accent text-accent-foreground"
                  : "text-foreground hover:bg-accent/60",
              )}
              onMouseEnter={() => onHoverIndex(index)}
              onClick={() => onSelect(option)}
            >
              {option.avatarUrl ? (
                <img
                  src={option.avatarUrl}
                  alt=""
                  className="size-4 shrink-0 rounded-full object-cover"
                />
              ) : null}
              <span className="shrink-0 font-medium">{option.label}</span>
              {option.secondary ? (
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {option.secondary}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BubbleButton({
  active = false,
  label,
  onClick,
  children,
}: {
  readonly active?: boolean;
  readonly label: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex size-6 items-center justify-center rounded transition-colors",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function IssueSelectionBubbleToolbar({
  editor,
  position,
  linkEditorOpen,
  onOpenLinkEditor,
  onCloseLinkEditor,
}: {
  readonly editor: Editor;
  readonly position: { readonly top: number; readonly left: number };
  readonly linkEditorOpen: boolean;
  readonly onOpenLinkEditor: () => void;
  readonly onCloseLinkEditor: () => void;
}) {
  const gt = useGT();
  const activeHref =
    typeof editor.getAttributes("link").href === "string"
      ? (editor.getAttributes("link").href as string)
      : "";
  const [urlDraft, setUrlDraft] = useState(activeHref);
  const [seedHref, setSeedHref] = useState(activeHref);
  if (seedHref !== activeHref) {
    setSeedHref(activeHref);
    setUrlDraft(activeHref);
  }

  const applyLink = () => {
    const trimmed = urlDraft.trim();
    if (trimmed.length === 0) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else {
      const href = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    onCloseLinkEditor();
  };

  const handleLinkKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyLink();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCloseLinkEditor();
      editor.commands.focus();
    }
  };

  return (
    <div
      role="toolbar"
      aria-label={gt`Text formatting`}
      data-issue-editor-popover
      className="fixed z-50 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      style={{ top: position.top, left: position.left }}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
        }
      }}
    >
      {linkEditorOpen ? (
        <div className="flex items-center gap-1 px-1">
          <input
            type="url"
            autoFocus
            value={urlDraft}
            onChange={(event) => setUrlDraft(event.target.value)}
            onKeyDown={handleLinkKeyDown}
            placeholder={gt`Paste or type a URL…`}
            aria-label={gt`Link URL`}
            className="h-6 w-52 rounded border border-border/80 bg-background px-2 text-xs text-foreground outline-none focus:border-ring"
          />
          <button
            type="button"
            className="h-6 rounded bg-primary px-2 text-xs font-medium text-primary-foreground hover:opacity-90"
            onClick={applyLink}
          >
            {gt`Apply`}
          </button>
          {activeHref ? (
            <>
              <a
                href={activeHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={gt`Open link`}
                className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              >
                <ExternalLinkIcon aria-hidden className="size-3.5" />
              </a>
              <BubbleButton
                label={gt`Remove link`}
                onClick={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  onCloseLinkEditor();
                }}
              >
                <Link2OffIcon aria-hidden className="size-3.5" />
              </BubbleButton>
            </>
          ) : null}
        </div>
      ) : (
        <>
          <BubbleButton
            active={editor.isActive("heading", { level: 1 })}
            label={gt`Heading 1`}
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          >
            <Heading1Icon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            active={editor.isActive("heading", { level: 2 })}
            label={gt`Heading 2`}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            <Heading2Icon aria-hidden className="size-3.5" />
          </BubbleButton>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <BubbleButton
            active={editor.isActive("bold")}
            label={gt`Bold`}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <BoldIcon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            active={editor.isActive("italic")}
            label={gt`Italic`}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <ItalicIcon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            active={editor.isActive("strike")}
            label={gt`Strikethrough`}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <StrikethroughIcon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            active={editor.isActive("code")}
            label={gt`Inline code`}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <CodeIcon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            active={editor.isActive("link")}
            label={gt`Link`}
            onClick={() => {
              setUrlDraft(activeHref);
              onOpenLinkEditor();
            }}
          >
            <Link2Icon aria-hidden className="size-3.5" />
          </BubbleButton>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <BubbleButton
            active={editor.isActive("taskList")}
            label={gt`Checklist`}
            onClick={() => editor.chain().focus().toggleTaskList().run()}
          >
            <CheckSquareIcon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            active={editor.isActive("blockquote")}
            label={gt`Quote`}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <QuoteIcon aria-hidden className="size-3.5" />
          </BubbleButton>
          <BubbleButton
            label={gt`Clear formatting`}
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
          >
            <RemoveFormattingIcon aria-hidden className="size-3.5" />
          </BubbleButton>
        </>
      )}
    </div>
  );
}

export function IssueTableToolbar({
  editor,
  position,
}: {
  readonly editor: Editor;
  readonly position: { readonly top: number; readonly left: number };
}) {
  const gt = useGT();
  return (
    <div
      role="toolbar"
      aria-label={gt`Table controls`}
      data-issue-editor-popover
      className="fixed z-40 flex items-center gap-0.5 rounded-md border border-border bg-popover/95 px-1 py-0.5 text-2xs text-popover-foreground shadow-md"
      style={{ top: position.top, left: position.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={() => editor.chain().focus().addRowAfter().run()}
      >
        <Rows3Icon aria-hidden className="size-3" />
        {gt`+ Row`}
      </button>
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={() => editor.chain().focus().addColumnAfter().run()}
      >
        <Columns3Icon aria-hidden className="size-3" />
        {gt`+ Col`}
      </button>
      <span aria-hidden className="mx-0.5 h-3.5 w-px bg-border" />
      <button
        type="button"
        className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={() => editor.chain().focus().deleteRow().run()}
      >
        {gt`Del row`}
      </button>
      <button
        type="button"
        className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={() => editor.chain().focus().deleteColumn().run()}
      >
        {gt`Del col`}
      </button>
      <button
        type="button"
        aria-label={gt`Delete table`}
        className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
        onClick={() => editor.chain().focus().deleteTable().run()}
      >
        <Trash2Icon aria-hidden className="size-3" />
      </button>
    </div>
  );
}

export function useSlashCommandItems(query: string, canUploadImage: boolean): SlashCommandItem[] {
  const messages = useMessages();
  return filterSlashCommands(query, canUploadImage, messages);
}
