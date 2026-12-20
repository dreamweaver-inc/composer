import {
  type SidebarRowToken,
  type SidebarRowLayout,
  type StoredSidebarRowLayout,
  isDefaultSidebarRowLayout as matchesLayout,
  resolveSidebarRowLayout as resolveLayout,
  storedSidebarRowLayout as storeLayout,
} from "@t3tools/client-runtime/thread-row-layout";

export * from "@t3tools/client-runtime/thread-row-layout";

const composerLayout = {
  top: ["title:wrap", "issues"],
  middle: [],
  bottom: [],
  hidden: [
    "projectIcon",
    "projectName",
    "environment",
    "branch",
    "terminals",
    "subagents",
    "pullRequest",
    "agents",
    "time",
  ],
} as const;

export const DEFAULT_SIDEBAR_ROW_LAYOUT = resolveLayout({}, composerLayout);
export function resolveSidebarRowLayout(stored: StoredSidebarRowLayout) {
  return Object.keys(stored).length === 0 ? DEFAULT_SIDEBAR_ROW_LAYOUT : resolveLayout(stored);
}
export function isDefaultSidebarRowLayout(layout: SidebarRowLayout) {
  return layout === DEFAULT_SIDEBAR_ROW_LAYOUT || matchesLayout(layout, composerLayout);
}
export function storedSidebarRowLayout(layout: SidebarRowLayout) {
  return storeLayout(layout, composerLayout);
}

const SHARED_TEXT_CLASS_NAME = "min-w-0 max-w-max basis-0 grow-[100]";

/**
 * Text items split a crowded line evenly and give back what they don't need, so a short branch
 * keeps its full width beside a long project name. Spacers get only what the text leaves over.
 */
export function sidebarRowItemFlexClassName(token: SidebarRowToken, titleStretches: boolean) {
  switch (token.id) {
    case "spacer":
      return "min-w-0 flex-1";
    case "title":
      // A crowded line still leaves the title a few characters.
      return titleStretches
        ? "min-w-12 basis-0 grow-[100]"
        : "min-w-12 max-w-max basis-0 grow-[100]";
    case "projectName":
      return SHARED_TEXT_CLASS_NAME;
    case "branch":
    case "environment":
      return token.form === "compact" ? "shrink-0" : SHARED_TEXT_CLASS_NAME;
    default:
      return "shrink-0";
  }
}
