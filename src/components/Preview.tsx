import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  copyTextFor,
  findCopyButton,
  mountCopyButtons,
  setCopyState,
  type CopyState,
} from "../lib/codeCopy";
import { headingSlug, renderMarkdown } from "../lib/markdown";
import { findLink, resolveLinkAction } from "../lib/previewLinks";
import { resolveImageSrc } from "../lib/previewImages";
import { drawMath, loadMath } from "../lib/mathMount";
import { TASK_CHECKBOX_CLASS } from "../lib/markdownExtensions";
import {
  findDiagramSlots,
  paintDiagram,
  type DiagramSlot,
} from "../lib/diagramMount";
import { peekDiagram, renderDiagram } from "../lib/diagramRenderer";
import {
  DEFAULT_SEARCH_OPTIONS,
  EMPTY_SEARCH_STATUS,
  type SearchOptions,
  type SearchStatus,
} from "../lib/documentSearch";
import type { Theme } from "../lib/preferences";
import { findPreviewMatches, paintPreviewMatches } from "../lib/previewSearch";
import {
  lineToOffset,
  normalizeAnchors,
  offsetToLine,
  type SyncAnchor,
} from "../lib/scrollSync";

export type PreviewHandle = {
  getScrollTop(): number;
  setScrollTop(top: number): void;
  /** Source line shown at the top of the viewport, or null before mount. */
  getSyncLine(): number | null;
  scrollToSyncLine(line: number): void;
  /** Select the first match at or after `fromLine`, or near the current match
      or scroll position when no line is given. */
  search(query: string, fromLine?: number, options?: SearchOptions): SearchStatus;
  findNext(): SearchStatus;
  findPrevious(): SearchStatus;
  /** Source line of the selected match, or of the top of the viewport. */
  getSearchLine(): number | null;
  getSelectedText(): string;
  focus(): void;
  /** Centre a source line and briefly tint the block it belongs to. */
  revealLine(line: number): void;
};

type PreviewProps = {
  markdown: string;
  /** Drives the colours of rendered diagrams; the rest of the pane uses CSS. */
  theme: Theme;
  /** The file being previewed, which relative links resolve against; null
      for an untitled document. */
  documentPath: string | null;
  /** Open another markpad document a link in the preview points to. */
  onOpenDocument: (path: string) => void;
  /** Text to highlight; empty while search is closed. */
  searchQuery: string;
  searchOptions?: SearchOptions;
  /** Reports matches recounted after the content changed. Present only while
      the preview owns the search; without it, matches are just highlighted. */
  onSearchResultChange?: (status: SearchStatus) => void;
  /** Fired on every scroll of the preview, user-driven or programmatic. */
  onScroll?: () => void;
  /** Whether images on the web are fetched; off keeps the preview offline. */
  allowRemoteImages: boolean;
  /** Flip the task list item written on a 1-based source line. */
  onToggleTask?: (line: number) => void;
};

// Local images go through Tauri's asset protocol. Outside the app (the plain
// Vite dev server, tests) there is none, so the path is used as-is.
function toFileUrl(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

// Diagram source is usually mid-edit, and every intermediate state would be
// rendered and thrown away, so a brand-new diagram waits this long for the
// typing to settle. Long enough to skip the noise, short enough that finishing a
// diagram feels immediate.
const NEW_DIAGRAM_DELAY_MS = 180;

// How long a copy button shows its outcome before turning back into a copy icon.
const COPY_FEEDBACK_MS = 1500;

const copyResetTimers = new WeakMap<HTMLElement, number>();

async function copyCode(button: HTMLElement): Promise<void> {
  const text = copyTextFor(button);
  if (text === null) return;
  let outcome: CopyState = "copied";
  try {
    await writeText(text);
  } catch (error) {
    console.warn("Failed to copy code:", error);
    outcome = "failed";
  }
  setCopyState(button, outcome);
  window.clearTimeout(copyResetTimers.get(button));
  copyResetTimers.set(
    button,
    window.setTimeout(() => setCopyState(button, "idle"), COPY_FEEDBACK_MS),
  );
}

const REVEAL_FLASH_MS = 1500;

/** The text selected inside `container`, as a range, if there is any. */
function selectionIn(container: HTMLElement): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  return container.contains(range.commonAncestorContainer) ? range : null;
}

/** Scroll `range` to the middle of the pane, and into view sideways too when it
    sits in a wide code block. */
function scrollToRange(container: HTMLElement, range: Range): void {
  let el = range.startContainer.parentElement;
  for (; el && el !== container; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement) el.open = true;
  }
  el = range.startContainer.parentElement;
  for (; el && el !== container; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue;
    const box = el.getBoundingClientRect();
    const target = range.getBoundingClientRect();
    if (target.left < box.left || target.right > box.right) {
      el.scrollLeft += target.left - box.left - el.clientWidth / 2;
    }
  }
  const box = container.getBoundingClientRect();
  const target = range.getBoundingClientRect();
  container.scrollTop +=
    target.top + target.height / 2 - box.top - container.clientHeight / 2;
}

const Preview = forwardRef<PreviewHandle, PreviewProps>(function Preview(
  {
    markdown,
    theme,
    documentPath,
    onOpenDocument,
    searchQuery,
    searchOptions = DEFAULT_SEARCH_OPTIONS,
    onSearchResultChange,
    onScroll,
    allowRemoteImages,
    onToggleTask,
  },
  ref,
) {
  const html = useMemo(
    () =>
      renderMarkdown(markdown, {
        resolveImageSrc: (src) =>
          resolveImageSrc(src, documentPath, {
            allowRemote: allowRemoteImages,
            toFileUrl,
          }),
      }),
    [markdown, documentPath, allowRemoteImages],
  );
  const divRef = useRef<HTMLDivElement>(null);

  // The preview never navigates the app's window: in-document anchors (e.g. a
  // table of contents linking to `#some-heading`) smooth-scroll *within* the
  // preview's own scroll container, web links open in the system browser, and
  // links to other documents open them in markpad, and anything else (an
  // image, a PDF, `javascript:` …) does nothing.
  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      // auxclick also fires for the right button; only a middle-click is a
      // link activation (one that would otherwise open a new window).
      if (event.type === "auxclick" && event.button !== 1) return;
      const clicked = event.target;
      if (
        clicked instanceof HTMLInputElement &&
        clicked.classList.contains(TASK_CHECKBOX_CLASS)
      ) {
        // The source is the truth: rewrite it, and the re-render shows the
        // new state. Letting the box flip on its own would show a state the
        // document does not have if the edit cannot be made.
        event.preventDefault();
        const line = Number(clicked.dataset.taskLine);
        if (event.type === "click" && Number.isFinite(line)) onToggleTask?.(line);
        return;
      }
      const copyButton = findCopyButton(event.target);
      if (copyButton) {
        // Raw HTML can put a block of code inside a link; only copy then.
        event.preventDefault();
        if (event.type === "click") void copyCode(copyButton);
        return;
      }
      const href = findLink(event.target);
      if (href === null) return;
      // We own every link outcome, so never let the click fall through to the
      // webview's default navigation (even if the anchor target is missing).
      event.preventDefault();
      const action = resolveLinkAction(href, documentPath);
      if (action.kind === "external") {
        void openUrl(action.url).catch((error: unknown) => {
          console.error(`Failed to open ${action.url}:`, error);
        });
        return;
      }
      if (action.kind === "document") {
        onOpenDocument(action.path);
        return;
      }
      if (action.kind !== "anchor") return;
      const container = divRef.current;
      if (!container) return;
      // Resolve the fragment through the same slugify the heading ids use, so a
      // hand-written link matches its heading despite punctuation/encoding
      // differences (see headingSlug). Decode any %-escapes markdown-it added.
      let fragment = action.fragment;
      try {
        fragment = decodeURIComponent(fragment);
      } catch {
        // Malformed %-sequence — fall back to the raw fragment.
      }
      const id = headingSlug(fragment);
      if (!id) return;
      const target = container.querySelector(`[id="${CSS.escape(id)}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [documentPath, onOpenDocument, onToggleTask],
  );

  // A `<form>` in the document's raw HTML would otherwise submit by navigating
  // the app's window to its action.
  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLDivElement>) => event.preventDefault(),
    [],
  );

  // Before paint, so the buttons are never seen arriving.
  useLayoutEffect(() => {
    if (divRef.current) mountCopyButtons(divRef.current);
  }, [html]);

  const matchesRef = useRef<Range[]>([]);
  // Options as last asked for: a search call can carry newer ones than the
  // props of this render.
  const searchOptionsRef = useRef(searchOptions);
  useLayoutEffect(() => {
    searchOptionsRef.current = searchOptions;
  }, [searchOptions]);
  // Index of the selected match; -1 for none, as always in split view.
  const currentMatchRef = useRef(-1);

  const searchStatus = useCallback(
    (): SearchStatus => ({
      current: currentMatchRef.current + 1,
      total: matchesRef.current.length,
    }),
    [],
  );

  const collectMatches = useCallback(
    (query: string) => {
      const container = divRef.current;
      // An empty document shows a placeholder, which is not its text.
      matchesRef.current =
        container && markdown !== ""
          ? findPreviewMatches(container, query, searchOptionsRef.current)
          : [];
    },
    [markdown],
  );

  const selectMatch = useCallback(
    (index: number): SearchStatus => {
      const range = matchesRef.current[index];
      if (!range || !divRef.current) return EMPTY_SEARCH_STATUS;
      currentMatchRef.current = index;
      paintPreviewMatches(matchesRef.current, index);
      scrollToRange(divRef.current, range);
      return searchStatus();
    },
    [searchStatus],
  );

  // Ranges die with the text they point into, so find the matches again
  // whenever that changes, keeping the user's place in the list.
  const refreshMatches = useCallback(() => {
    collectMatches(searchQuery);
    currentMatchRef.current = onSearchResultChange
      ? Math.min(currentMatchRef.current, matchesRef.current.length - 1)
      : -1;
    paintPreviewMatches(matchesRef.current, currentMatchRef.current);
    if (searchQuery !== "") onSearchResultChange?.(searchStatus());
  }, [collectMatches, searchQuery, onSearchResultChange, searchStatus]);

  const refreshMatchesRef = useRef(refreshMatches);
  useLayoutEffect(() => {
    refreshMatchesRef.current = refreshMatches;
  }, [refreshMatches]);

  // Draw every diagram in the pane that has already been rendered, and report
  // back the ones that still need an engine. Reading the DOM afresh each time is
  // what makes this safe to call after an await: React rebuilds this pane's
  // children whenever the markdown changes (and once more on mount under
  // StrictMode), so an element captured earlier may no longer be the one on
  // screen. Painting only from the cache keeps it cheap enough to repeat.
  const drawRenderedDiagrams = useCallback(
    (container: HTMLElement, forTheme: Theme): DiagramSlot[] => {
      const missing: DiagramSlot[] = [];
      for (const slot of findDiagramSlots(container, forTheme)) {
        const cached = peekDiagram(slot.format, forTheme, slot.source);
        if (cached) {
          paintDiagram(slot, forTheme, cached);
        } else {
          missing.push(slot);
        }
      }
      return missing;
    },
    [],
  );

  // Diagrams are drawn once the markdown is in the DOM, because the engines
  // measure their labels against the real layout — and they are megabytes, so
  // they load only when a document actually contains a diagram.
  //
  // Every keystroke rebuilds this pane's HTML, which throws away the SVG of
  // every diagram in the document. Redrawing an unchanged one from the cache
  // therefore happens here, synchronously and before the browser paints, so
  // editing prose next to a diagram cannot make it blink. Only source that has
  // never been rendered takes the slow path.
  useLayoutEffect(() => {
    const container = divRef.current;
    if (!container) return;
    const missing = drawRenderedDiagrams(container, theme);
    if (missing.length === 0) return;

    const timer = window.setTimeout(() => {
      for (const slot of missing) {
        void renderDiagram(slot.format, theme, slot.source).then(() => {
          // The result is in the cache now; draw whatever the pane currently
          // holds. Anything the user has since edited away is simply not there
          // to draw, and its own pass will pick it up.
          const live = divRef.current;
          if (!live) return;
          drawRenderedDiagrams(live, theme);
          // A diagram that failed now shows its source, which is searchable.
          refreshMatchesRef.current();
        });
      }
    }, NEW_DIAGRAM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [html, theme, drawRenderedDiagrams]);

  // Math, drawn before paint once KaTeX is loaded; the first formula in a
  // session waits for the engine and its fonts.
  useLayoutEffect(() => {
    const container = divRef.current;
    if (!container || drawMath(container)) return;
    let cancelled = false;
    void loadMath().then(
      () => {
        const live = divRef.current;
        if (cancelled || !live) return;
        drawMath(live);
        refreshMatchesRef.current();
      },
      (error: unknown) => console.warn("Failed to load the math engine:", error),
    );
    return () => {
      cancelled = true;
    };
  }, [html]);

  // After the diagrams above, whose state decides whether their source counts.
  // New options (match case …) change which text matches, like new content.
  useLayoutEffect(() => {
    refreshMatches();
  }, [html, refreshMatches, searchOptions]);
  useLayoutEffect(() => () => paintPreviewMatches([], -1), []);

  const lineCount = useMemo(() => markdown.split("\n").length, [markdown]);

  // Measuring every block costs one getBoundingClientRect per element, and a
  // scroll event can arrive every frame, so the result is cached until
  // something that could have moved a block happens: new content, a reflow
  // (an image finished loading — scrollHeight changes), or a pane resize.
  const cacheRef = useRef<{
    html: string;
    scrollHeight: number;
    clientWidth: number;
    anchors: SyncAnchor[];
  } | null>(null);

  const readAnchors = useCallback((): SyncAnchor[] => {
    const container = divRef.current;
    if (!container) return [];
    const { scrollHeight, clientWidth } = container;
    const cached = cacheRef.current;
    if (
      cached &&
      cached.html === html &&
      cached.scrollHeight === scrollHeight &&
      cached.clientWidth === clientWidth
    ) {
      return cached.anchors;
    }

    // Viewport y of the content's origin (offset 0), which is above the
    // container's top edge by however far it is scrolled.
    const originY = container.getBoundingClientRect().top - container.scrollTop;
    const raw: SyncAnchor[] = [{ line: 1, offset: 0 }];
    for (const el of container.querySelectorAll<HTMLElement>(
      "[data-source-line]",
    )) {
      const line = Number(el.dataset.sourceLine);
      if (!Number.isFinite(line)) continue;
      raw.push({ line, offset: el.getBoundingClientRect().top - originY });
    }
    // Tail anchor: one line past the document maps to the end of the content,
    // so the last block interpolates instead of clamping to its own top.
    raw.push({ line: lineCount + 1, offset: scrollHeight });

    const anchors = normalizeAnchors(raw);
    cacheRef.current = { html, scrollHeight, clientWidth, anchors };
    return anchors;
  }, [html, lineCount]);

  useImperativeHandle(
    ref,
    () => ({
      getScrollTop: () => divRef.current?.scrollTop ?? 0,
      setScrollTop: (top) => {
        if (divRef.current) {
          divRef.current.scrollTop = top;
        }
      },
      getSyncLine: () => {
        const container = divRef.current;
        if (!container) return null;
        return offsetToLine(readAnchors(), container.scrollTop);
      },
      scrollToSyncLine: (line) => {
        const container = divRef.current;
        if (!container) return;
        container.scrollTop = lineToOffset(readAnchors(), line);
      },
      search: (query, fromLine, options) => {
        const container = divRef.current;
        if (!container) return EMPTY_SEARCH_STATUS;
        if (options) searchOptionsRef.current = options;
        const paneTop = container.getBoundingClientRect().top;
        const paneBottom = paneTop + container.clientHeight;

        // Where to look from, as a viewport y and, for text on a shared line,
        // the exact spot in the document.
        let top = paneTop;
        let anchor: Range | null = null;
        if (fromLine !== undefined) {
          top += lineToOffset(readAnchors(), fromLine) - container.scrollTop;
        } else {
          const previous = matchesRef.current[currentMatchRef.current];
          anchor = selectionIn(container) ?? previous ?? null;
          if (anchor) {
            const { top: y, bottom } = anchor.getBoundingClientRect();
            // Scrolled away from since: carry on from what is on screen.
            if (bottom <= paneTop || y >= paneBottom) anchor = null;
          }
        }

        collectMatches(query);
        const matches = matchesRef.current;
        if (matches.length === 0) {
          currentMatchRef.current = -1;
          paintPreviewMatches(matches, -1);
          return searchStatus();
        }
        const index = matches.findIndex((range) => {
          if (anchor) {
            return range.compareBoundaryPoints(Range.START_TO_START, anchor) >= 0;
          }
          const box = range.getBoundingClientRect();
          return box.height > 0 && box.bottom > top;
        });
        return selectMatch(Math.max(index, 0));
      },
      findNext: () => {
        const total = matchesRef.current.length;
        return selectMatch((currentMatchRef.current + 1) % total);
      },
      findPrevious: () => {
        const total = matchesRef.current.length;
        const current = currentMatchRef.current;
        return selectMatch(current > 0 ? current - 1 : total - 1);
      },
      getSearchLine: () => {
        const container = divRef.current;
        if (!container) return null;
        // The match's own block, rather than a line interpolated from its
        // offset, which could land past the match in a long paragraph.
        const match = matchesRef.current[currentMatchRef.current];
        const block = match?.startContainer.parentElement?.closest<HTMLElement>(
          "[data-source-line]",
        );
        return block
          ? Number(block.dataset.sourceLine)
          : offsetToLine(readAnchors(), container.scrollTop);
      },
      getSelectedText: () => {
        const range = divRef.current && selectionIn(divRef.current);
        return range ? range.toString().trim() : "";
      },
      focus: () => divRef.current?.focus({ preventScroll: true }),
      revealLine: (line) => {
        const container = divRef.current;
        if (!container) return;
        container.scrollTop =
          lineToOffset(readAnchors(), line) - container.clientHeight / 2;

        // The innermost block starting closest above the line.
        let block: HTMLElement | null = null;
        let blockLine = 0;
        for (const el of container.querySelectorAll<HTMLElement>(
          "[data-source-line]",
        )) {
          const start = Number(el.dataset.sourceLine);
          if (start <= line && start >= blockLine) {
            block = el;
            blockLine = start;
          }
        }
        // A fence carries its line on the <code>, but the <pre> is the block.
        block = block?.closest("pre") ?? block;
        block?.animate(
          {
            backgroundColor: [
              "var(--selection)",
              getComputedStyle(block).backgroundColor,
            ],
          },
          { duration: REVEAL_FLASH_MS, easing: "ease-in" },
        );
      },
    }),
    [readAnchors, collectMatches, selectMatch, searchStatus],
  );

  if (markdown === "") {
    return (
      <div
        ref={divRef}
        onScroll={onScroll}
        className="markpad-preview h-full overflow-auto p-4 text-sm italic text-[color:var(--muted)]"
      >
        Preview will appear here.
      </div>
    );
  }

  return (
    <div
      ref={divRef}
      // Focusable from code only: closing search puts the keyboard back here.
      tabIndex={-1}
      onClick={handleClick}
      onAuxClick={handleClick}
      onSubmit={handleSubmit}
      onScroll={onScroll}
      className="markpad-preview h-full overflow-auto p-4 outline-none"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});

Preview.displayName = "Preview";

export default Preview;
