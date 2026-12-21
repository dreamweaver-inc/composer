import { useState } from "react";

import { type ResizableWidthHandlers, useResizableWidth } from "./useResizableWidth";
import { observeResize } from "../lib/observeResize";

export interface PreviewPanelInlineSize {
  readonly width: number;
  readonly handlers: ResizableWidthHandlers;
  /** Ref-callback body for the panel host: measures the row the panel shares. */
  readonly observeRow: (host: HTMLElement) => () => void;
}

const PREVIEW_PANEL_WIDTH_STORAGE_KEY = "t3code:preview-panel-width";
const PREVIEW_PANEL_MIN_WIDTH = 360;
const PREVIEW_PANEL_MAX_WIDTH_FRACTION = 0.7;
const COMPACT_MIN_WIDTH = 240;
/** Below this, the sibling chat column's composer overflows. */
const SIBLING_COLUMN_MIN_WIDTH = 360;
const PREVIEW_PANEL_DEFAULT_WIDTH = 540;

export function usePreviewPanelInlineSize(
  options: {
    readonly enabled?: boolean | undefined;
    readonly compact?: boolean;
    readonly widthStorageKey?: string | undefined;
    readonly defaultWidth?: number | undefined;
    readonly container?: HTMLElement | null | undefined;
  } = {},
): PreviewPanelInlineSize {
  const enabled = options.enabled ?? true;
  const container = options.container;
  const compact = options.compact ?? false;
  const minWidth = compact ? COMPACT_MIN_WIDTH : PREVIEW_PANEL_MIN_WIDTH;
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  const [rowLimit, setRowLimit] = useState(Infinity);
  const viewportLimit = Math.floor(viewportWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION);
  // Keep max >= min so a narrow window cannot overwrite the saved width on drag end.
  const maxWidth = Math.max(minWidth, Math.min(rowLimit, viewportLimit));
  // Until the first drag the queue follows the window, as it did at its fixed CSS width.
  const defaultWidth = compact
    ? Math.round(Math.min(viewportWidth * 0.25, Math.max(280, viewportWidth * 0.22), 420))
    : PREVIEW_PANEL_DEFAULT_WIDTH;
  const { width, handlers } = useResizableWidth({
    storageKey: options.widthStorageKey ?? PREVIEW_PANEL_WIDTH_STORAGE_KEY,
    defaultWidth: options.defaultWidth ?? defaultWidth,
    minWidth,
    maxWidth,
    edge: "left",
  });
  const observeRow = (host: HTMLElement) => {
    const row = container ?? (enabled ? host.parentElement : null) ?? null;
    // The panel's own window: a thread pop-out has its own width.
    const view = host.ownerDocument.defaultView ?? window;
    // Ref callbacks run before paint, so the width is clamped without an over-wide
    // flash on mount. Ignore row changes beyond the cap during sidebar drags.
    const measure = () => {
      const available = row ? row.clientWidth - SIBLING_COLUMN_MIN_WIDTH : Infinity;
      setViewportWidth(view.innerWidth);
      setRowLimit(
        available < view.innerWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION ? available : Infinity,
      );
    };
    measure();
    let frame = 0;
    const onResize = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    view.addEventListener("resize", onResize);
    const stopObserving = row ? observeResize(row, measure) : undefined;
    return () => {
      view.removeEventListener("resize", onResize);
      if (frame !== 0) window.cancelAnimationFrame(frame);
      stopObserving?.();
    };
  };
  return { width, handlers, observeRow };
}
