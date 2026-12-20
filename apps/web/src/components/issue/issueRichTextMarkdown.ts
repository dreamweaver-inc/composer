import type { JSONContent } from "@tiptap/core";

/**
 * Bidirectional GFM Markdown <-> Tiptap JSON conversion for issue descriptions.
 * Covers headings, paragraphs, inline marks, links, autolinks, bullet/ordered/task lists
 * (nested), blockquotes, fenced code blocks, horizontal rules, GFM tables, and images.
 */

type InlineNode = JSONContent;

interface TextMark {
  readonly type: "bold" | "italic" | "strike" | "code" | "link";
  readonly attrs?: Record<string, unknown>;
}

const IMAGE_LINE_RE =
  /^!\[((?:\\.|[^\]\\])*)\]\((?:<([^>\n]+)>|([^\s)]+))(?:\s+"((?:\\.|[^"\\])*)")?\)\s*$/;
const HTML_IMG_LINE_RE = /^<img\b([^>]*?)\/?>$/i;
const HEADING_RE = /^(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*$/;
const HR_RE = /^[ \t]*(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const FENCE_OPEN_RE = /^([ \t]{0,3})(`{3,}|~{3,})([^\n]*)$/;
const TASK_ITEM_RE = /^([ \t]*)[-*+][ \t]+\[([ xX])\](?:[ \t]+(.*)|$)/;
const BULLET_ITEM_RE = /^([ \t]*)[-*+][ \t]+(.*)$/;
const ORDERED_ITEM_RE = /^([ \t]*)(\d+)[.)][ \t]+(.*)$/;
const BLOCKQUOTE_RE = /^[ \t]*>(?:[ \t]?(.*))?$/;
const TABLE_SEP_CELL_RE = /^:?-{1,}:?$/;

function indentWidth(raw: string): number {
  let width = 0;
  for (const ch of raw) {
    width += ch === "\t" ? 2 : 1;
  }
  return width;
}

function unescapeMarkdownText(value: string): string {
  return value.replace(/\\([\\`*_{}[\]()#+\-.!|>~"])/g, "$1");
}

function isClosingFence(line: string, fenceChar: string, fenceLen: number): boolean {
  const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!match) return false;
  const run = match[1]!;
  return run[0] === fenceChar && run.length >= fenceLen;
}

function splitTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return null;
  let body = trimmed;
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === "\\" && i + 1 < body.length && body[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string, expectedCols: number): boolean {
  const cells = splitTableRow(line);
  if (!cells || cells.length === 0) return false;
  if (cells.length !== expectedCols && expectedCols > 0) return false;
  return cells.every((cell) => TABLE_SEP_CELL_RE.test(cell.trim()));
}

function withMark(nodes: InlineNode[], mark: TextMark): InlineNode[] {
  return nodes.map((node) => {
    if (node.type !== "text") return node;
    const existing = node.marks ?? [];
    if (existing.some((m) => m.type === mark.type)) return node;
    return { ...node, marks: [...existing, mark] };
  });
}

function mergeAdjacentText(nodes: InlineNode[]): InlineNode[] {
  const out: InlineNode[] = [];
  for (const node of nodes) {
    const prev = out.at(-1);
    if (
      prev &&
      prev.type === "text" &&
      node.type === "text" &&
      JSON.stringify(prev.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      prev.text = `${prev.text ?? ""}${node.text ?? ""}`;
    } else {
      out.push(node);
    }
  }
  return out;
}

function findClosingBracket(source: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseLinkDestination(
  source: string,
  parenStart: number,
): { href: string; title?: string; endIndex: number } | null {
  if (source[parenStart] !== "(") return null;
  let i = parenStart + 1;
  while (i < source.length && source[i] === " ") i += 1;
  let href = "";
  if (source[i] === "<") {
    const closeAngle = source.indexOf(">", i + 1);
    if (closeAngle === -1) return null;
    href = source.slice(i + 1, closeAngle);
    i = closeAngle + 1;
  } else {
    let parenDepth = 0;
    const start = i;
    while (i < source.length) {
      const ch = source[i]!;
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "(") {
        parenDepth += 1;
        i += 1;
        continue;
      }
      if (ch === ")") {
        if (parenDepth === 0) break;
        parenDepth -= 1;
        i += 1;
        continue;
      }
      if (/\s/.test(ch)) break;
      i += 1;
    }
    href = unescapeMarkdownText(source.slice(start, i));
  }
  while (i < source.length && source[i] === " ") i += 1;
  let title: string | undefined;
  if (source[i] === '"' || source[i] === "'") {
    const quote = source[i]!;
    i += 1;
    const start = i;
    while (i < source.length && source[i] !== quote) {
      if (source[i] === "\\") i += 2;
      else i += 1;
    }
    if (i >= source.length) return null;
    title = unescapeMarkdownText(source.slice(start, i));
    i += 1;
    while (i < source.length && source[i] === " ") i += 1;
  }
  if (source[i] !== ")") return null;
  return { href, ...(title !== undefined ? { title } : {}), endIndex: i };
}

function findMatchingDelimiter(source: string, start: number, delimiter: string): number {
  let i = start;
  while (i < source.length) {
    if (source[i] === "\\") {
      i += 2;
      continue;
    }
    if (source[i] === "`") {
      const tickRun = /^`+/.exec(source.slice(i))![0];
      const closeTick = source.indexOf(tickRun, i + tickRun.length);
      if (closeTick !== -1) {
        i = closeTick + tickRun.length;
        continue;
      }
    }
    if (source.startsWith(delimiter, i)) {
      if (delimiter === "*" && source[i + 1] === "*" && source[i + 2] !== "*") {
        i += 2;
        continue;
      }
      if (i > start) return i;
    }
    i += 1;
  }
  return -1;
}

function parseInline(source: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  const pushText = (text: string) => {
    if (text.length > 0) nodes.push({ type: "text", text });
  };

  while (i < source.length) {
    // Hard line break represented as \n inside a paragraph
    if (source[i] === "\n") {
      nodes.push({ type: "hardBreak" });
      i += 1;
      continue;
    }

    // Escaped punctuation
    if (source[i] === "\\" && i + 1 < source.length) {
      const next = source[i + 1]!;
      if (next === "\n") {
        nodes.push({ type: "hardBreak" });
        i += 2;
        continue;
      }
      if (/[\\`*_{}[\]()#+\-.!|>~"]/.test(next)) {
        pushText(next);
        i += 2;
        continue;
      }
    }

    // Inline code span
    if (source[i] === "`") {
      const ticks = /^`+/.exec(source.slice(i))![0];
      const close = source.indexOf(ticks, i + ticks.length);
      if (close !== -1) {
        let code = source.slice(i + ticks.length, close);
        if (
          code.length >= 2 &&
          code.startsWith(" ") &&
          code.endsWith(" ") &&
          code.trim().length > 0
        ) {
          code = code.slice(1, -1);
        }
        if (code.length > 0) {
          nodes.push({ type: "text", text: code, marks: [{ type: "code" }] });
        }
        i = close + ticks.length;
        continue;
      }
    }

    // Inline image ![alt](src)
    if (source[i] === "!" && source[i + 1] === "[") {
      const closeBracket = findClosingBracket(source, i + 1);
      if (closeBracket !== -1 && source[closeBracket + 1] === "(") {
        const dest = parseLinkDestination(source, closeBracket + 1);
        if (dest && dest.href.length > 0) {
          const alt = unescapeMarkdownText(source.slice(i + 2, closeBracket));
          nodes.push({
            type: "image",
            attrs: {
              src: dest.href,
              alt,
              ...(dest.title ? { title: dest.title } : {}),
            },
          });
          i = dest.endIndex + 1;
          continue;
        }
      }
    }

    // Markdown link [label](url)
    if (source[i] === "[") {
      const closeBracket = findClosingBracket(source, i);
      if (closeBracket !== -1 && source[closeBracket + 1] === "(") {
        const dest = parseLinkDestination(source, closeBracket + 1);
        if (dest && dest.href.length > 0) {
          const inner = parseInline(source.slice(i + 1, closeBracket));
          if (inner.length > 0) {
            nodes.push(...withMark(inner, { type: "link", attrs: { href: dest.href } }));
          } else {
            nodes.push({
              type: "text",
              text: dest.href,
              marks: [{ type: "link", attrs: { href: dest.href } }],
            });
          }
          i = dest.endIndex + 1;
          continue;
        }
      }
    }

    // Angle-bracket autolink <https://...>
    if (source[i] === "<") {
      const auto = /^<(https?:\/\/[^\s>]+)>/.exec(source.slice(i));
      if (auto) {
        const href = auto[1]!;
        nodes.push({
          type: "text",
          text: href,
          marks: [{ type: "link", attrs: { href } }],
        });
        i += auto[0].length;
        continue;
      }
    }

    // Bare URL autolink (not immediately preceded by alphanumeric)
    if (
      (source.startsWith("https://", i) || source.startsWith("http://", i)) &&
      (i === 0 || !/[A-Za-z0-9]/.test(source[i - 1]!))
    ) {
      const bare = /^https?:\/\/[^\s<>()]+/.exec(source.slice(i));
      if (bare) {
        let href = bare[0];
        while (/[.,;:!?]$/.test(href)) href = href.slice(0, -1);
        nodes.push({
          type: "text",
          text: href,
          marks: [{ type: "link", attrs: { href } }],
        });
        i += href.length;
        continue;
      }
    }

    if (source.startsWith("***", i)) {
      const close = findMatchingDelimiter(source, i + 3, "***");
      if (close !== -1) {
        const inner = parseInline(source.slice(i + 3, close));
        nodes.push(...withMark(withMark(inner, { type: "bold" }), { type: "italic" }));
        i = close + 3;
        continue;
      }
    }

    // Bold **text** or __text__
    if (source.startsWith("**", i) || source.startsWith("__", i)) {
      const delim = source.slice(i, i + 2);
      const validWordBoundary = delim === "**" || i === 0 || !/\w/.test(source[i - 1]!);
      if (validWordBoundary) {
        const close = findMatchingDelimiter(source, i + 2, delim);
        if (close !== -1 && (delim === "**" || !/\w/.test(source[close + 2] ?? ""))) {
          const inner = parseInline(source.slice(i + 2, close));
          nodes.push(...withMark(inner, { type: "bold" }));
          i = close + 2;
          continue;
        }
      }
    }

    if (source.startsWith("~~", i)) {
      const close = findMatchingDelimiter(source, i + 2, "~~");
      if (close !== -1) {
        const inner = parseInline(source.slice(i + 2, close));
        nodes.push(...withMark(inner, { type: "strike" }));
        i = close + 2;
        continue;
      }
    }

    // Italic *text* or _text_
    if ((source[i] === "*" || source[i] === "_") && source[i + 1] !== " ") {
      const delim = source[i]!;
      const validWordBoundary = delim === "*" || i === 0 || !/\w/.test(source[i - 1]!);
      if (validWordBoundary) {
        const close = findMatchingDelimiter(source, i + 1, delim);
        if (
          close !== -1 &&
          source[close - 1] !== " " &&
          (delim === "*" || !/\w/.test(source[close + 1] ?? ""))
        ) {
          const inner = parseInline(source.slice(i + 1, close));
          nodes.push(...withMark(inner, { type: "italic" }));
          i = close + 1;
          continue;
        }
      }
    }

    pushText(source[i]!);
    i += 1;
  }

  return mergeAdjacentText(nodes);
}

function parseHtmlImgLine(line: string): JSONContent | null {
  const match = HTML_IMG_LINE_RE.exec(line.trim());
  if (!match) return null;
  const attrsRaw = match[1] ?? "";
  const readAttr = (name: string): string | undefined => {
    const attrMatch = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attrsRaw);
    return attrMatch?.[1] ?? attrMatch?.[2];
  };
  const src = readAttr("src")?.trim();
  if (!src) return null;
  const alt = readAttr("alt") ?? "";
  const title = readAttr("title");
  return {
    type: "image",
    attrs: {
      src,
      alt,
      ...(title !== undefined && title.length > 0 ? { title } : {}),
    },
  };
}

function trimEdgeHardBreaks(nodes: InlineNode[]): InlineNode[] {
  let start = 0;
  let end = nodes.length;
  while (start < end && nodes[start]?.type === "hardBreak") start += 1;
  while (end > start && nodes[end - 1]?.type === "hardBreak") end -= 1;
  return nodes.slice(start, end);
}

/**
 * Splits parsed inline content around `image` nodes so block images are never nested inside
 * a `paragraph` (where ProseMirror's block-image schema would otherwise drop them).
 */
function paragraphBlocks(text: string): JSONContent[] {
  const content = parseInline(text);
  if (content.length === 0) return [{ type: "paragraph" }];
  if (!content.some((node) => node.type === "image")) {
    return [{ type: "paragraph", content }];
  }
  const blocks: JSONContent[] = [];
  let inlineChunk: InlineNode[] = [];
  const flushChunk = () => {
    const trimmed = trimEdgeHardBreaks(inlineChunk);
    inlineChunk = [];
    if (trimmed.length === 0) return;
    if (trimmed.every((n) => n.type === "text" && (n.text ?? "").trim().length === 0)) return;
    blocks.push({ type: "paragraph", content: trimmed });
  };
  for (const node of content) {
    if (node.type === "image") {
      flushChunk();
      blocks.push(node);
    } else {
      inlineChunk.push(node);
    }
  }
  flushChunk();
  return blocks.length > 0 ? blocks : [{ type: "paragraph" }];
}

function paragraphNode(text: string): JSONContent {
  const content = parseInline(text).filter((node) => node.type !== "image");
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

type ListKind = "taskList" | "bulletList" | "orderedList";

interface ParsedListLine {
  readonly kind: ListKind;
  readonly indent: number;
  readonly checked?: boolean;
  readonly start?: number;
  readonly text: string;
}

function matchListLine(line: string): ParsedListLine | null {
  const task = TASK_ITEM_RE.exec(line);
  if (task) {
    return {
      kind: "taskList",
      indent: indentWidth(task[1]!),
      checked: task[2]!.toLowerCase() === "x",
      text: task[3] ?? "",
    };
  }
  const bullet = BULLET_ITEM_RE.exec(line);
  if (bullet) {
    return {
      kind: "bulletList",
      indent: indentWidth(bullet[1]!),
      text: bullet[2]!,
    };
  }
  const ordered = ORDERED_ITEM_RE.exec(line);
  if (ordered) {
    return {
      kind: "orderedList",
      indent: indentWidth(ordered[1]!),
      start: Number.parseInt(ordered[2]!, 10) || 1,
      text: ordered[3]!,
    };
  }
  return null;
}

function isBlockStarter(lines: readonly string[], index: number): boolean {
  const line = lines[index]!;
  if (line.trim().length === 0) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (matchListLine(line) !== null) return true;
  if (IMAGE_LINE_RE.test(line.trim())) return true;
  if (HTML_IMG_LINE_RE.test(line.trim())) return true;
  if (
    index + 1 < lines.length &&
    splitTableRow(line) !== null &&
    isTableSeparator(lines[index + 1]!, splitTableRow(line)!.length)
  ) {
    return true;
  }
  return false;
}

function parseListBlock(
  lines: readonly string[],
  startIndex: number,
  baseIndent: number,
  kind: ListKind,
): { node: JSONContent; nextIndex: number } {
  const items: JSONContent[] = [];
  let i = startIndex;
  const firstMatch = matchListLine(lines[startIndex]!)!;
  const orderedStart = firstMatch.start ?? 1;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim().length === 0) {
      // Check if the list continues after a single blank line
      let lookahead = i + 1;
      while (lookahead < lines.length && lines[lookahead]!.trim().length === 0) {
        lookahead += 1;
      }
      const next = lookahead < lines.length ? matchListLine(lines[lookahead]!) : null;
      if (next && next.indent >= baseIndent && (next.indent > baseIndent || next.kind === kind)) {
        i = lookahead;
        continue;
      }
      break;
    }

    const matched = matchListLine(line);
    if (!matched || matched.indent < baseIndent) break;
    if (matched.indent === baseIndent && matched.kind !== kind) break;

    if (matched.indent > baseIndent) {
      // Nested list attached to previous item
      const nested = parseListBlock(lines, i, matched.indent, matched.kind);
      const previous = items.at(-1);
      if (previous) {
        previous.content = [...(previous.content ?? []), nested.node];
      } else {
        items.push({
          type: kind === "taskList" ? "taskItem" : "listItem",
          ...(kind === "taskList" ? { attrs: { checked: false } } : {}),
          content: [{ type: "paragraph" }, nested.node],
        });
      }
      i = nested.nextIndex;
      continue;
    }

    // Collect continuation lines indented under this list item
    const textLines = [matched.text];
    i += 1;
    while (i < lines.length) {
      const cont = lines[i]!;
      if (cont.trim().length === 0) break;
      if (matchListLine(cont) !== null) break;
      const contIndent = indentWidth(/^[ \t]*/.exec(cont)![0]);
      if (contIndent >= baseIndent + 2) {
        textLines.push(cont.trim());
        i += 1;
      } else {
        break;
      }
    }

    const itemContent: JSONContent[] = paragraphBlocks(textLines.join("\n"));
    if (itemContent[0]?.type !== "paragraph") {
      itemContent.unshift({ type: "paragraph" });
    }

    // Check for immediately following nested lists
    while (i < lines.length) {
      const peek = matchListLine(lines[i]!);
      if (peek && peek.indent > baseIndent) {
        const nested = parseListBlock(lines, i, peek.indent, peek.kind);
        itemContent.push(nested.node);
        i = nested.nextIndex;
      } else {
        break;
      }
    }

    items.push({
      type: kind === "taskList" ? "taskItem" : "listItem",
      ...(kind === "taskList" ? { attrs: { checked: matched.checked === true } } : {}),
      content: itemContent,
    });
  }

  const node: JSONContent =
    kind === "orderedList" && orderedStart !== 1
      ? { type: "orderedList", attrs: { start: orderedStart }, content: items }
      : { type: kind, content: items };

  return { node, nextIndex: i };
}

function parseBlocks(lines: readonly string[]): JSONContent[] {
  const blocks: JSONContent[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim().length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      const fenceStr = fence[2]!;
      const language = fence[3]!.trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !isClosingFence(lines[i]!, fenceStr[0]!, fenceStr.length)) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const codeText = codeLines.join("\n");
      blocks.push({
        type: "codeBlock",
        attrs: { language },
        ...(codeText.length > 0 ? { content: [{ type: "text", text: codeText }] } : {}),
      });
      continue;
    }

    // Standalone block image (Markdown or HTML <img>)
    const imageMatch = IMAGE_LINE_RE.exec(line.trim());
    if (imageMatch) {
      const alt = unescapeMarkdownText(imageMatch[1] ?? "");
      const src = imageMatch[2] ?? imageMatch[3] ?? "";
      const title = imageMatch[4] !== undefined ? unescapeMarkdownText(imageMatch[4]) : undefined;
      blocks.push({
        type: "image",
        attrs: {
          src,
          alt,
          ...(title !== undefined ? { title } : {}),
        },
      });
      i += 1;
      continue;
    }

    const htmlImage = parseHtmlImgLine(line);
    if (htmlImage) {
      blocks.push(htmlImage);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: "horizontalRule" });
      i += 1;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const text = (heading[2] ?? "").trim();
      const inline = parseInline(text);
      blocks.push({
        type: "heading",
        attrs: { level },
        ...(inline.length > 0 ? { content: inline } : {}),
      });
      i += 1;
      continue;
    }

    // GFM Table
    const headerCells = splitTableRow(line);
    if (
      headerCells &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1]!, headerCells.length)
    ) {
      const colCount = headerCells.length;
      const rows: JSONContent[] = [
        {
          type: "tableRow",
          content: headerCells.map((cell) => ({
            type: "tableHeader",
            content: [paragraphNode(cell)],
          })),
        },
      ];
      i += 2;
      while (i < lines.length && lines[i]!.trim().length > 0) {
        const rowCells = splitTableRow(lines[i]!);
        if (!rowCells) break;
        const normalized = Array.from({ length: colCount }, (_, idx) => rowCells[idx] ?? "");
        rows.push({
          type: "tableRow",
          content: normalized.map((cell) => ({
            type: "tableCell",
            content: [paragraphNode(cell)],
          })),
        });
        i += 1;
      }
      blocks.push({ type: "table", content: rows });
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const match = BLOCKQUOTE_RE.exec(lines[i]!);
        if (!match) break;
        quoteLines.push(match[1] ?? "");
        i += 1;
      }
      const inner = parseBlocks(quoteLines);
      blocks.push({
        type: "blockquote",
        content: inner.length > 0 ? inner : [{ type: "paragraph" }],
      });
      continue;
    }

    // Lists (task, bullet, ordered)
    const listMatch = matchListLine(line);
    if (listMatch) {
      const parsed = parseListBlock(lines, i, listMatch.indent, listMatch.kind);
      blocks.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    // Paragraph (join consecutive plain lines into hard breaks)
    const paraLines: string[] = [];
    while (i < lines.length && !isBlockStarter(lines, i)) {
      const rawLine = lines[i]!;
      // Strip trailing double spaces or trailing backslash used for markdown line breaks
      paraLines.push(rawLine.replace(/(?: {2}|\\)$/, ""));
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(...paragraphBlocks(paraLines.join("\n")));
    } else {
      // Defensive fallback so parser always makes forward progress
      blocks.push(...paragraphBlocks(line));
      i += 1;
    }
  }

  return blocks;
}

export function markdownToTiptapDoc(markdown: string): JSONContent {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  if (normalized.trim().length === 0) {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }
  const content = parseBlocks(normalized.split("\n"));
  return {
    type: "doc",
    content: content.length > 0 ? content : [{ type: "paragraph" }],
  };
}

function formatInlineDestination(url: string): string {
  if (/[\s()<>]/.test(url)) return `<${url}>`;
  return url;
}

function escapeTableCell(text: string): string {
  return text.replace(/\n+/g, "<br>").replace(/\|/g, "\\|");
}

function wrapCodeSpan(text: string): string {
  const runs = [...text.matchAll(/`+/g)].map((m) => m[0].length);
  const longest = runs.length > 0 ? Math.max(...runs) : 0;
  const ticks = "`".repeat(longest + 1);
  const needsPad =
    text.startsWith("`") || text.endsWith("`") || (text.startsWith(" ") && text.endsWith(" "));
  return needsPad ? `${ticks} ${text} ${ticks}` : `${ticks}${text}${ticks}`;
}

function serializeInline(nodes: readonly JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return "";
  let out = "";
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      out += "  \n";
      continue;
    }
    if (node.type === "image") {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      const title =
        typeof node.attrs?.title === "string" && node.attrs.title.length > 0
          ? ` "${node.attrs.title.replaceAll('"', '\\"')}"`
          : "";
      if (src.length > 0) {
        out += `![${alt.replaceAll("[", "\\[").replaceAll("]", "\\]")}](${formatInlineDestination(src)}${title})`;
      }
      continue;
    }
    if (node.type !== "text") continue;
    let chunk = node.text ?? "";
    const marks = node.marks ?? [];
    const hasCode = marks.some((m) => m.type === "code");
    const hasBold = marks.some((m) => m.type === "bold");
    const hasItalic = marks.some((m) => m.type === "italic");
    const hasStrike = marks.some((m) => m.type === "strike");
    const linkMark = marks.find((m) => m.type === "link");

    if (hasCode) {
      chunk = wrapCodeSpan(chunk);
    }
    if (hasItalic) {
      chunk = `*${chunk}*`;
    }
    if (hasBold) {
      chunk = `**${chunk}**`;
    }
    if (hasStrike) {
      chunk = `~~${chunk}~~`;
    }
    if (linkMark && typeof linkMark.attrs?.href === "string" && linkMark.attrs.href.length > 0) {
      const href = linkMark.attrs.href;
      if (chunk === href && !hasCode && !hasBold && !hasItalic && !hasStrike) {
        chunk = href;
      } else {
        chunk = `[${chunk}](${formatInlineDestination(href)})`;
      }
    }
    out += chunk;
  }
  return out;
}

function serializeList(node: JSONContent, indent: string): string {
  const items = node.content ?? [];
  const lines: string[] = [];
  const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;

  items.forEach((item, index) => {
    const marker =
      node.type === "taskList"
        ? `- [${item.attrs?.checked === true ? "x" : " "}] `
        : node.type === "orderedList"
          ? `${start + index}. `
          : "- ";
    const childIndent = `${indent}${" ".repeat(marker.length)}`;
    const children = item.content ?? [];
    if (children.length === 0) {
      lines.push(`${indent}${marker.trimEnd()}`);
      return;
    }
    const first = children[0]!;
    const firstText =
      first.type === "paragraph"
        ? serializeInline(first.content).replace(/\n/g, `\n${childIndent}`)
        : serializeBlock(first, childIndent).trimStart();
    lines.push(`${indent}${marker}${firstText}`);

    for (let c = 1; c < children.length; c++) {
      const child = children[c]!;
      if (
        child.type === "bulletList" ||
        child.type === "orderedList" ||
        child.type === "taskList"
      ) {
        lines.push(serializeList(child, `${indent}  `));
      } else {
        const rendered = serializeBlock(child, childIndent);
        if (rendered.length > 0) lines.push(rendered);
      }
    }
  });

  return lines.join("\n");
}

function serializeTable(node: JSONContent): string {
  const rows = node.content ?? [];
  if (rows.length === 0) return "";
  const matrix = rows.map((row) =>
    (row.content ?? []).map((cell) => {
      const blocks = cell.content ?? [];
      const text = blocks
        .map((b) => serializeInline(b.content))
        .join(" ")
        .trim();
      return escapeTableCell(text);
    }),
  );
  const colCount = Math.max(1, ...matrix.map((r) => r.length));
  const padRow = (cells: string[]) =>
    `| ${Array.from({ length: colCount }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  const header = padRow(matrix[0] ?? []);
  const separator = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`;
  const body = matrix.slice(1).map(padRow);
  return [header, separator, ...body].join("\n");
}

function serializeCodeBlock(node: JSONContent): string {
  const language = typeof node.attrs?.language === "string" ? node.attrs.language.trim() : "";
  const code = (node.content ?? []).map((child) => child.text ?? "").join("");
  const tickRuns = [...code.matchAll(/`{3,}/g)].map((m) => m[0].length);
  const fenceLen = Math.max(3, ...tickRuns.map((n) => n + 1));
  const fence = "`".repeat(fenceLen);
  return `${fence}${language}\n${code}\n${fence}`;
}

function serializeBlock(node: JSONContent, indent = ""): string {
  switch (node.type) {
    case "paragraph": {
      const text = serializeInline(node.content);
      return indent
        ? text
            .split("\n")
            .map((l) => `${indent}${l}`)
            .join("\n")
        : text;
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
      return `${"#".repeat(level)} ${serializeInline(node.content)}`.trimEnd();
    }
    case "bulletList":
    case "orderedList":
    case "taskList":
      return serializeList(node, indent);
    case "blockquote": {
      const inner = serializeBlocks(node.content ?? []);
      return inner
        .split("\n")
        .map((line) => (line.length > 0 ? `> ${line}` : ">"))
        .join("\n");
    }
    case "codeBlock":
      return serializeCodeBlock(node);
    case "horizontalRule":
      return "---";
    case "table":
      return serializeTable(node);
    case "image": {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
      if (!src || node.attrs?.uploading === true) return "";
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      const title =
        typeof node.attrs?.title === "string" && node.attrs.title.length > 0
          ? ` "${node.attrs.title.replaceAll('"', '\\"')}"`
          : "";
      return `![${alt.replaceAll("[", "\\[").replaceAll("]", "\\]")}](${formatInlineDestination(src)}${title})`;
    }
    default:
      return serializeInline(node.content);
  }
}

function serializeBlocks(blocks: readonly JSONContent[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    const serialized = serializeBlock(block);
    // Preserve empty paragraphs only between other non-empty blocks if explicitly present;
    // collapse empty doc to "".
    if (serialized.length === 0 && blocks.length === 1) {
      return "";
    }
    parts.push(serialized);
  }
  return parts
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

export function tiptapDocToMarkdown(doc: JSONContent): string {
  const blocks = doc.content ?? [];
  if (blocks.length === 0) return "";
  return serializeBlocks(blocks);
}

/** True when pasted plain text looks like structured Markdown worth parsing into rich blocks. */
export function looksLikeStructuredMarkdown(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let signals = 0;
  for (const line of lines) {
    if (
      HEADING_RE.test(line) ||
      TASK_ITEM_RE.test(line) ||
      FENCE_OPEN_RE.test(line) ||
      HR_RE.test(line) ||
      BLOCKQUOTE_RE.test(line) ||
      IMAGE_LINE_RE.test(line.trim()) ||
      HTML_IMG_LINE_RE.test(line.trim()) ||
      BULLET_ITEM_RE.test(line) ||
      ORDERED_ITEM_RE.test(line)
    ) {
      signals += 1;
    }
    if (/\*\*[^*\n]+\*\*|~~[^~\n]+~~|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)/.test(line)) {
      signals += 1;
    }
    if (signals >= 1) return true;
  }
  return false;
}
