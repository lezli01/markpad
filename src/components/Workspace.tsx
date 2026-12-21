import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  clampSplitRatio,
  getSplitRatio,
  setSplitRatio as persistSplitRatio,
  SPLIT_MAX,
  SPLIT_MIN,
} from "../lib/preferences";
import Editor, { type EditorHandle } from "./Editor";
import Preview, { type PreviewHandle } from "./Preview";
import FormatToolbar from "./FormatToolbar";
import DataToolbar from "./DataToolbar";
import SearchBar from "./SearchBar";
import GoToLineBar from "./GoToLineBar";
import StatusBar, { type CursorInfo } from "./StatusBar";
import type { TextFormat } from "../lib/textFormat";
import type { GoToTarget } from "../lib/textStats";
import type { FormatAction } from "../lib/formatActions";
import type { DataAction } from "../lib/dataActions";
import {
  DOCUMENT_LANGUAGES,
  isDataLanguage,
  LANGUAGE_LABELS,
  type DocumentLanguage,
} from "../lib/documentLanguage";
import type { Theme, ViewMode } from "../lib/preferences";
import type { SearchOptions, SearchStatus } from "../lib/documentSearch";

type WorkspaceProps = {
  text: string;
  /** Path of the open file, or null when untitled (see Preview). */
  documentPath: string | null;
  onOpenDocument: (path: string) => void;
  language: DocumentLanguage;
  viewMode: ViewMode;
  /** Passed through to the preview, which draws diagrams in the theme's colours. */
  theme: Theme;
  onTextChange: (next: string) => void;
  onFormat: (id: FormatAction) => void;
  onDataAction: (id: DataAction) => void;
  /** Parse-error message from a data-language action, or null on success (clears
      any previously shown banner). */
  onDataActionResult: (error: string | null) => void;
  onLanguageChange: (language: DocumentLanguage) => void;
  modKey: string;
  searchOpen: boolean;
  searchFocusRequest: number;
  searchQuery: string;
  searchStatus: SearchStatus;
  onSearchQueryChange: (query: string) => void;
  onFindNext: () => void;
  onFindPrevious: () => void;
  onSearchResultChange: (status: SearchStatus) => void;
  onCloseSearch: () => void;
  searchOptions: SearchOptions;
  onSearchOptionsChange: (options: SearchOptions) => void;
  replaceOpen: boolean;
  onReplaceOpenChange: (open: boolean) => void;
  replaceText: string;
  onReplaceTextChange: (text: string) => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  replaceFocusRequest: number;
  format: TextFormat;
  onFormatChange: (format: TextFormat) => void;
  goToOpen: boolean;
  goToFocusRequest: number;
  onOpenGoTo: () => void;
  onCloseGoTo: () => void;
  spellcheck: boolean;
  fontSize: number;
  onPasteImage: (image: Blob) => Promise<string | null>;
  /** Whether the preview fetches images from the web. */
  allowRemoteImages: boolean;
  /** Ref objects (not callback refs): scroll sync reads both handles here. */
  editorRef?: RefObject<EditorHandle | null>;
  previewRef?: RefObject<PreviewHandle | null>;
};

// Flat, edge-to-edge panes (no rounded "island" cards, no gaps). Panes share the
// main surface and are separated only by a hairline divider in split view.
const pane =
  "flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[color:var(--bg)]";

// Fixed-height header so the editor's format toolbar and the preview's label
// line up their bottom borders exactly, regardless of which controls each holds.
const paneHeader =
  "flex items-center justify-between gap-2 px-4 h-11 shrink-0 border-b border-[color:var(--border)]";

const paneLabel =
  "shrink-0 text-xs font-medium uppercase tracking-wide text-[color:var(--muted)] select-none";

// The drop-down list of a native <select> is painted by the browser, outside our
// CSS tree, and it takes its surface from the control's own background. A
// transparent control therefore leaves the open list on the platform's default
// (light) palette even in the dark theme, so the background is set to the same
// --bg the pane already shows through it — identical when closed, themed when
// open — and the options carry the colors explicitly for the same reason.
const languageSelect =
  "shrink-0 rounded-md border border-[color:var(--border)] bg-[color:var(--bg)] px-1.5 py-1 text-xs font-medium text-[color:var(--muted)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-colors";

const languageOption = "bg-[color:var(--bg)] text-[color:var(--text)]";

type SyncSource = "editor" | "preview";

export default function Workspace({
  documentPath,
  onOpenDocument,
  text,
  language,
  viewMode,
  theme,
  onTextChange,
  onFormat,
  onDataAction,
  onDataActionResult,
  onLanguageChange,
  modKey,
  searchOpen,
  searchFocusRequest,
  searchQuery,
  searchStatus,
  onSearchQueryChange,
  onFindNext,
  onFindPrevious,
  onSearchResultChange,
  onCloseSearch,
  searchOptions,
  onSearchOptionsChange,
  replaceOpen,
  onReplaceOpenChange,
  replaceText,
  onReplaceTextChange,
  onReplace,
  onReplaceAll,
  replaceFocusRequest,
  format,
  onFormatChange,
  goToOpen,
  goToFocusRequest,
  onOpenGoTo,
  onCloseGoTo,
  spellcheck,
  fontSize,
  onPasteImage,
  allowRemoteImages,
  editorRef,
  previewRef,
}: WorkspaceProps) {
  const [activeFormats, setActiveFormats] = useState<FormatAction[]>([]);
  const [cursor, setCursor] = useState<CursorInfo | null>(null);
  const lineCount = useMemo(() => {
    let lines = 1;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lines++;
    return lines;
  }, [text]);

  // In preview-only mode the hidden editor still moves, but the reader is
  // looking at the preview, so that is what scrolls.
  function handleGoTo(target: GoToTarget) {
    onCloseGoTo();
    if (viewMode === "preview" && !isData) {
      previewRef?.current?.revealLine(target.line);
    } else {
      editorRef?.current?.goTo(target.line, target.column);
    }
  }

  // Data documents (JSON, YAML, XML) are editor-only: the markdown preview would render
  // the buffer as markdown garbage, so it is never mounted and the view mode is
  // effectively "editor" regardless of the (untouched) saved preference.
  const isData = isDataLanguage(language);

  // Editor MUST stay mounted across every view-mode switch so CodeMirror's
  // selection, cursor, and undo history survive (per research.md §3, FR-012).
  // In "preview" mode it is hidden via Tailwind's `hidden` (display: none),
  // not unmounted. Preview is pure and may be conditionally rendered.
  const editorHidden = !isData && viewMode === "preview";
  const previewMounted = !isData && viewMode !== "editor";
  const isSplit = !isData && viewMode === "split";

  // Scroll sync, split view only — with a single pane there is nothing to
  // follow.
  //
  // Moving one pane makes *that* pane fire its own scroll event, which would
  // bounce straight back and fight the user. The echo is recognised by value:
  // the position written to a pane is remembered, and that pane's next scroll
  // event is ignored if it reports exactly that position.
  //
  // Recognising it by time instead (hold a "who is driving" lock, release it
  // on the next animation frame) does not work. A programmatic scroll queues
  // its event for the *following* frame's scroll steps, and those run before
  // that frame's animation-frame callbacks, so the lock is already gone when
  // the echo lands — the driving pane then gets dragged off by however much
  // the mapping is not perfectly invertible (~180px in a mixed document).
  // Waiting an extra frame fixes the ordering but latches the lock forever
  // whenever frames stop arriving, e.g. while the window is hidden.
  const echoScrollTop = useRef<Record<SyncSource, number | null>>({
    editor: null,
    preview: null,
  });

  const syncFrom = useCallback(
    (source: SyncSource) => {
      const editor = editorRef?.current;
      const preview = previewRef?.current;
      if (!isSplit || !editor || !preview) return;
      const from = source === "editor" ? editor : preview;
      const to = source === "editor" ? preview : editor;
      const other: SyncSource = source === "editor" ? "preview" : "editor";

      if (echoScrollTop.current[source] === from.getScrollTop()) {
        echoScrollTop.current[source] = null; // our own write bouncing back
        return;
      }
      const line = from.getSyncLine();
      if (line === null) return;

      to.scrollToSyncLine(line);
      // Read back rather than trusting the requested offset: the browser
      // clamps at the ends of the scroll range, and the echo will report the
      // clamped value.
      echoScrollTop.current[other] = to.getScrollTop();
    },
    [isSplit, editorRef, previewRef],
  );

  const handleEditorScroll = useCallback(() => syncFrom("editor"), [syncFrom]);
  const handlePreviewScroll = useCallback(
    () => syncFrom("preview"),
    [syncFrom],
  );

  const layoutClass = isSplit
    ? "flex flex-1 min-h-0 flex-col md:flex-row"
    : "flex flex-1 min-h-0 flex-col";

  // The divider lives on the preview pane and only appears in split view, so a
  // single visible pane never shows a stray edge line.
  const previewDivider = isSplit
    ? " border-t border-[color:var(--border)] md:border-t-0"
    : "";

  // In split view the editor takes `splitRatio` of the width; the divider
  // between the panes drags it, and a double-click evens it out again.
  const [splitRatio, setSplitRatioState] = useState(() => getSplitRatio());
  const layoutRef = useRef<HTMLDivElement>(null);
  const changeSplit = useCallback((ratio: number, persist: boolean) => {
    const next = clampSplitRatio(ratio);
    setSplitRatioState(next);
    if (persist) persistSplitRatio(next);
  }, []);
  const startSplitDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const layout = layoutRef.current;
      if (!layout || event.button !== 0) return;
      event.preventDefault();
      const bounds = layout.getBoundingClientRect();
      const handle = event.currentTarget;
      handle.setPointerCapture(event.pointerId);
      let latest = splitRatio;
      const move = (e: PointerEvent) => {
        latest = (e.clientX - bounds.left) / bounds.width;
        changeSplit(latest, false);
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        changeSplit(latest, true);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    },
    [splitRatio, changeSplit],
  );
  const splitStyle = (share: number) =>
    isSplit ? { flexGrow: share, flexBasis: 0 } : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {searchOpen && (
        <SearchBar
          query={searchQuery}
          status={searchStatus}
          modKey={modKey}
          focusRequest={searchFocusRequest}
          onQueryChange={onSearchQueryChange}
          onNext={onFindNext}
          onPrevious={onFindPrevious}
          onClose={onCloseSearch}
          options={searchOptions}
          onOptionsChange={onSearchOptionsChange}
          replaceOpen={replaceOpen}
          onReplaceOpenChange={onReplaceOpenChange}
          replaceText={replaceText}
          onReplaceTextChange={onReplaceTextChange}
          canReplace={!editorHidden}
          onReplace={onReplace}
          onReplaceAll={onReplaceAll}
          replaceFocusRequest={replaceFocusRequest}
        />
      )}
      {goToOpen && (
        <GoToLineBar
          lineCount={lineCount}
          focusRequest={goToFocusRequest}
          onGo={handleGoTo}
          onClose={onCloseGoTo}
        />
      )}
      <div className={layoutClass} ref={layoutRef}>
        <section
          className={`${pane}${editorHidden ? " hidden" : ""}`}
          style={splitStyle(splitRatio)}
          aria-label="Editor"
        >
          <div className={paneHeader}>
            <span className={paneLabel}>Editor</span>
            <div className="flex min-w-0 items-center gap-2">
              {/* Toolbar stays a single row and scrolls sideways when the pane is
                  too narrow, so the header height (and its border) never shifts.
                  p-1 keeps each button's focus ring from being clipped by the
                  scroll container; the wheel handler lets a plain vertical mouse
                  wheel reach the toolbar while its scrollbar is hidden. */}
              <div
                className="min-w-0 overflow-x-auto no-scrollbar p-1"
                onWheel={(e) => {
                  if (e.deltaY !== 0 && e.deltaX === 0) {
                    e.currentTarget.scrollLeft += e.deltaY;
                  }
                }}
              >
                {isData ? (
                  <DataToolbar language={language} onAction={onDataAction} />
                ) : (
                  <FormatToolbar
                    onFormat={onFormat}
                    modKey={modKey}
                    activeFormats={activeFormats}
                  />
                )}
              </div>
              <select
                className={languageSelect}
                aria-label="Document language"
                title="Document language"
                value={language}
                onChange={(e) =>
                  onLanguageChange(e.target.value as DocumentLanguage)
                }
              >
                {DOCUMENT_LANGUAGES.map((option) => (
                  <option key={option} className={languageOption} value={option}>
                    {LANGUAGE_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex-1 min-h-0 px-4 py-2">
            <Editor
              ref={editorRef}
              value={text}
              language={language}
              onChange={onTextChange}
              onActiveFormatsChange={setActiveFormats}
              onDataActionResult={onDataActionResult}
              searchQuery={searchOpen && !editorHidden ? searchQuery : ""}
              searchOptions={searchOptions}
              onSearchResultChange={
                searchOpen && !editorHidden ? onSearchResultChange : undefined
              }
              onScroll={handleEditorScroll}
              onCursorChange={setCursor}
              spellcheck={spellcheck}
              fontSize={fontSize}
              onPasteImage={onPasteImage}
            />
          </div>
        </section>
        {isSplit && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize editor and preview"
            aria-valuemin={SPLIT_MIN * 100}
            aria-valuemax={SPLIT_MAX * 100}
            aria-valuenow={Math.round(splitRatio * 100)}
            tabIndex={0}
            onPointerDown={startSplitDrag}
            onDoubleClick={() => changeSplit(0.5, true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                changeSplit(splitRatio + (e.key === "ArrowLeft" ? -0.02 : 0.02), true);
              }
            }}
            className="relative hidden w-px shrink-0 cursor-col-resize bg-[color:var(--border)] transition-colors hover:bg-[color:var(--accent)] focus:outline-none focus-visible:bg-[color:var(--accent)] md:block before:absolute before:inset-y-0 before:-left-1 before:-right-1 before:z-10 before:content-['']"
          />
        )}
        {previewMounted && (
          <section
            className={`${pane}${previewDivider}`}
            style={splitStyle(1 - splitRatio)}
            aria-label="Preview"
          >
            <div className={paneHeader}>
              <span className={paneLabel}>Preview</span>
            </div>
            <div className="flex-1 min-h-0">
              <Preview
                ref={previewRef}
                markdown={text}
                theme={theme}
                documentPath={documentPath}
                onOpenDocument={onOpenDocument}
                searchQuery={searchOpen ? searchQuery : ""}
                searchOptions={searchOptions}
                onSearchResultChange={
                  searchOpen && editorHidden ? onSearchResultChange : undefined
                }
                onScroll={handlePreviewScroll}
                allowRemoteImages={allowRemoteImages}
                onToggleTask={(line) => editorRef?.current?.toggleTask(line)}
              />
            </div>
          </section>
        )}
      </div>
      <StatusBar
        text={text}
        cursor={cursor}
        showWords={!isData}
        format={format}
        onFormatChange={onFormatChange}
        onGoToLine={onOpenGoTo}
        modKey={modKey}
      />
    </div>
  );
}
