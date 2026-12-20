import { describe, expect, it } from "vite-plus/test";

import {
  looksLikeStructuredMarkdown,
  markdownToTiptapDoc,
  tiptapDocToMarkdown,
} from "./issueRichTextMarkdown";

function roundTrip(markdown: string): string {
  return tiptapDocToMarkdown(markdownToTiptapDoc(markdown));
}

describe("issueRichTextMarkdown", () => {
  it("handles empty and whitespace-only bodies", () => {
    expect(roundTrip("")).toBe("");
    expect(roundTrip("   \n\n  ")).toBe("");
  });

  it("round-trips headings, inline marks, and links", () => {
    const md = [
      "# Heading 1",
      "",
      "## Heading 2",
      "",
      "A **bold**, *italic*, ~~struck~~, and `inline` line with [Linear](https://linear.app).",
    ].join("\n");
    expect(roundTrip(md)).toBe(md);
  });

  it("round-trips nested task lists and bullet/ordered lists", () => {
    const md = [
      "- [ ] Top task",
      "  - [x] Nested done",
      "- [x] Second task",
      "",
      "1. First",
      "2. Second",
    ].join("\n");
    expect(roundTrip(md)).toBe(md);
  });

  it("round-trips fenced code blocks with language and inner backticks", () => {
    const md = ["```ts", "const x = 1;", "```"].join("\n");
    expect(roundTrip(md)).toBe(md);

    const nestedFence = "````markdown\n```js\nhello()\n```\n````";
    expect(roundTrip(nestedFence)).toBe(nestedFence);
  });

  it("round-trips GFM tables", () => {
    const md = [
      "| Stage | Status |",
      "| --- | --- |",
      "| Scan | **Done** |",
      "| Render | In Progress |",
    ].join("\n");
    expect(roundTrip(md)).toBe(md);
  });

  it("round-trips blockquotes, horizontal rules, and standalone images", () => {
    const md = [
      "> Important scratchpad note",
      "",
      "---",
      "",
      "![Architecture diagram](https://uploads.linear.app/abc/diagram.png)",
    ].join("\n");
    expect(roundTrip(md)).toBe(md);
  });

  it("omits in-flight uploading images from serialized markdown", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Notes" }] },
        {
          type: "image",
          attrs: { src: "blob:http://localhost/123", alt: "shot.png", uploading: true },
        },
      ],
    };
    expect(tiptapDocToMarkdown(doc)).toBe("Notes");
  });

  it("splits inline images out of paragraphs and parses HTML img tags as block images", () => {
    const inlineDoc = markdownToTiptapDoc(
      "Look at this screenshot:\n![shot](https://uploads.linear.app/abc/shot.png) and notes",
    );
    expect(inlineDoc.content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Look at this screenshot:" }] },
      {
        type: "image",
        attrs: { src: "https://uploads.linear.app/abc/shot.png", alt: "shot" },
      },
      { type: "paragraph", content: [{ type: "text", text: " and notes" }] },
    ]);

    const htmlImgDoc = markdownToTiptapDoc(
      '<img width="600" alt="diagram" src="https://uploads.linear.app/abc/diagram.png" />',
    );
    expect(htmlImgDoc.content).toEqual([
      {
        type: "image",
        attrs: { src: "https://uploads.linear.app/abc/diagram.png", alt: "diagram" },
      },
    ]);
  });

  it("detects structured markdown for smart paste", () => {
    expect(looksLikeStructuredMarkdown("## Plan\n- [ ] Step 1")).toBe(true);
    expect(looksLikeStructuredMarkdown("Check [Linear](https://linear.app)")).toBe(true);
    expect(looksLikeStructuredMarkdown("just a plain sentence")).toBe(false);
  });
});
