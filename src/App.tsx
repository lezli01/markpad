import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { writeHtml, readText } from "@tauri-apps/plugin-clipboard-manager";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import SettingsDialog, { type Settings } from "./components/SettingsDialog";
import ShortcutsDialog from "./components/ShortcutsDialog";
import { subscribeToMenu, printDocument, type MenuCommand } from "./lib/menu";
import {
  clipboardHtml,
  exportHtmlDocument,
  preparePrint,
  printFileName,
} from "./lib/exportHtml";
import type { EditorState, StateEffect } from "@codemirror/state";
import Workspace from "./components/Workspace";
import Toolbar from "./components/Toolbar";
import ErrorBanner from "./components/ErrorBanner";
import ExternalChangeBanner from "./components/ExternalChangeBanner";
import RecentsPanel, { type RecentEntry } from "./components/RecentsPanel";
import WorkspaceSearchPanel from "./components/WorkspaceSearchPanel";
import OutlinePanel from "./components/OutlinePanel";
import FileTreePanel from "./components/FileTreePanel";
import { markdownHeadings } from "./lib/markdown";
import ConfirmDialog from "./components/ConfirmDialog";
import PromptDialog from "./components/PromptDialog";
import UpdateDialog from "./components/UpdateDialog";
import UpdatePopover from "./components/UpdatePopover";
import type { EditorHandle } from "./components/Editor";
import type { PreviewHandle } from "./components/Preview";
import {
  openTextFile,
  openTextFileByPath,
  openTextFileByPathWithStamp,
  openWorkspaceFolder,
  pickExportPath,
  pickSavePath,
  renamePath,
  savePastedImage,
  saveTextFile,
  saveTextFileAs,
  setWindowTitle,
  statTextFile,
  subscribeToAppFocus,
  subscribeToFileDrops,
  trashPath,
} from "./lib/fileOpen";
import {
  dirname,
  isImagePath,
  joinName,
  linkDestination,
  relativeTo,
} from "./lib/paths";
import {
  acknowledgedBaseline,
  checkForExternalChange,
  needsDiskCheck,
  outcomeStillApplies,
  type DiskBaseline,
  type ExternalChange,
} from "./lib/externalChange";
import { getPendingFiles, subscribeToOpenFiles } from "./lib/launchFiles";
import { subscribeToQuit } from "./lib/quit";
import {
  loadSession,
  saveSession,
  writeSession,
  type SessionItem,
  type SessionRecord,
} from "./lib/session";
import { releaseUrl } from "./lib/updates";
import {
  asTextFormat,
  DEFAULT_FORMAT,
  sameFormat,
  type TextFormat,
} from "./lib/textFormat";
import { useUpdates } from "./lib/useUpdates";
import {
  asDocumentLanguage,
  defaultExtension,
  hasLanguageExtension,
  isDataLanguage,
  resolveLanguage,
  type DocumentLanguage,
} from "./lib/documentLanguage";
import {
  DEFAULT_SEARCH_OPTIONS,
  EMPTY_SEARCH_STATUS,
  isDocumentSearchShortcut,
  isReplaceShortcut,
  type SearchOptions,
  type SearchStatus,
} from "./lib/documentSearch";
import {
  DEFAULT_WORKSPACE_SEARCH_OPTIONS,
  DEFAULT_WORKSPACE_SEARCH_SCOPE,
  isWorkspaceSearchShortcut,
  replaceInText,
  searchOpenFiles,
  searchWorkspace,
  type WorkspaceSearchOptions,
  type OpenFileSearchSource,
  type WorkspaceSearchFile,
  type WorkspaceSearchScope,
  type WorkspaceSearchStatus,
} from "./lib/workspaceSearch";
import {
  getAutoSave,
  getEditorFontSize,
  getRemoteImages,
  getSpellcheck,
  getThemeChoice,
  getZoom,
  resolveSystemTheme,
  setEditorFontSize as persistEditorFontSize,
  setRemoteImages as persistRemoteImages,
  setSpellcheck as persistSpellcheck,
  setThemeChoice as persistThemeChoice,
  setZoom as persistZoom,
  stepZoom,
  type ThemeChoice,
  getWorkspaceRoot,
  setWorkspaceRoot as persistWorkspaceRoot,
  getSidebarCollapsed,
  getSidebarWidth,
  getViewMode,
  setAutoSave as persistAutoSave,
  setSidebarCollapsed as persistSidebarCollapsed,
  setSidebarWidth as persistSidebarWidth,
  setViewMode as persistViewMode,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  type Theme,
  type ViewMode,
} from "./lib/preferences";

export type ItemId = string;

/**
 * A recents entry. Files on disk are reloaded lazily (buffer released when they
 * go inactive and clean); untitled drafts and any modified item keep their live
 * buffer in memory. `text`/`savedText` are only meaningful while `loaded`.
 */
export type RecentItem = {
  id: ItemId;
  kind: "file" | "untitled";
  path: string | null;
  name: string;
  loaded: boolean;
  text: string;
  savedText: string;
  /** How the buffer will be written: encoding, byte-order mark, line endings.
      Changing it from the status bar is an edit like any other, so it is
      compared against `savedFormat` when deciding whether there is unsaved
      work. Only meaningful while `loaded`. */
  format: TextFormat;
  savedFormat: TextFormat;
  lastActive: number;
  /** Manual language choice from the pane-header toggle; null means "derive
      from the path" (see resolveLanguage). Cleared on Save-As, where the
      chosen extension becomes authoritative. */
  languageOverride: DocumentLanguage | null;
  /** The disk revision this buffer has been reconciled against, for spotting
      outside edits (see lib/externalChange.ts). Only meaningful while `loaded`. */
  diskBaseline: DiskBaseline;
  /** An outside edit to this file that the user has not answered yet; null when
      there is none. Files whose buffer was released never carry one — they are
      re-read from disk on activation. */
  external: ExternalChange | null;
};

type ItemSnapshot = {
  state: EditorState;
  scrollSnapshot: StateEffect<unknown>;
  previewScrollTop: number;
};

type SidebarView = "recents" | "workspaceSearch" | "outline" | "files";

/** Something closed that Reopen closed (Mod+Shift+T) can bring back. A draft
    keeps its text, as closing it may have discarded it. */
type ClosedEntry =
  | { kind: "file"; path: string }
  | {
      kind: "untitled";
      name: string;
      text: string;
      format: TextFormat;
      languageOverride: DocumentLanguage | null;
    };

const MAX_CLOSED = 20;

type PendingLocation = {
  itemId: ItemId;
  lineNumber: number;
};

const MAX_ITEMS = 50;
const AUTO_SAVE_DEBOUNCE_MS = 1500;
const SESSION_DEBOUNCE_MS = 400;

// An item shows in the top "modified" tier (and keeps its buffer) when it's an
// untitled draft, or a file with unsaved edits.
function isModified(item: RecentItem): boolean {
  return item.kind === "untitled" || hasUnsavedWork(item);
}

// Whether removing the item would discard actual unsaved content (drives the
// confirm prompt). An empty untitled has nothing to lose.
function hasUnsavedWork(item: RecentItem): boolean {
  return (
    item.text !== item.savedText || !sameFormat(item.format, item.savedFormat)
  );
}

// Display order: modified items on top, then clean items; MRU within each tier.
function sortItems(items: RecentItem[]): RecentItem[] {
  return [...items].sort((a, b) => {
    const am = isModified(a) ? 1 : 0;
    const bm = isModified(b) ? 1 : 0;
    if (am !== bm) return bm - am;
    return b.lastActive - a.lastActive;
  });
}

// What to persist: clean files as a path, everything with unsaved work in full.
function buildSessionRecord(
  items: RecentItem[],
  activeId: ItemId | null,
): SessionRecord {
  const displayed = sortItems(items);
  const sessionItems = displayed.map((t): SessionItem => {
    const keepText = isModified(t);
    return {
      kind: t.kind,
      path: t.kind === "untitled" ? null : t.path,
      name: t.name,
      dirty: hasUnsavedWork(t),
      text: keepText ? t.text : null,
      saved_text: keepText ? t.savedText : null,
      format: keepText ? t.format : null,
      saved_format: keepText ? t.savedFormat : null,
      language: t.languageOverride,
    };
  });
  const index = displayed.findIndex((t) => t.id === activeId);
  return {
    version: 2,
    items: sessionItems,
    active_index: index >= 0 ? index : null,
  };
}

function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function clampWidth(px: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, px));
}

const nextItemId = (() => {
  let n = 0;
  return (): ItemId => `item-${++n}`;
})();

function makeUntitledLabel(existing: RecentItem[]): string {
  let max = 0;
  for (const t of existing) {
    if (t.kind !== "untitled") continue;
    const m = /^Untitled-(\d+)$/.exec(t.name);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return `Untitled-${max + 1}`;
}

const kbdClass =
  "inline-flex items-center justify-center min-w-[2.25rem] px-2 py-0.5 text-xs font-medium rounded border border-[color:var(--border)] bg-[color:var(--panel)] text-[color:var(--text)] font-mono";

function EmptyState({ modKey }: { modKey: string }) {
  return (
    <div className="h-full flex items-center justify-center bg-[color:var(--bg)]">
      <div className="text-center max-w-sm px-6">
        <h2 className="text-lg font-semibold text-[color:var(--text)] mb-2">
          No file open
        </h2>
        <p className="text-sm text-[color:var(--muted)] mb-6">
          Open an existing Markdown, JSON, YAML, or XML file, or create a new one to
          start editing.
        </p>
        <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center text-sm text-[color:var(--text)] text-left">
          <kbd className={kbdClass}>{modKey}+N</kbd>
          <span>New file</span>
          <kbd className={kbdClass}>{modKey}+O</kbd>
          <span>Open file</span>
          <kbd className={kbdClass}>{modKey}+S</kbd>
          <span>Save current file</span>
          <kbd className={kbdClass}>{modKey}+Shift+F</kbd>
          <span>Search open files or a folder</span>
        </div>
      </div>
    </div>
  );
}

const ISSUES_URL = "https://github.com/lezli01/markpad/issues";

const isMacPlatform =
  typeof navigator !== "undefined" &&
  /mac/i.test(navigator.platform || navigator.userAgent || "");

function App() {
  const [items, setItems] = useState<RecentItem[]>([]);
  const [activeId, setActiveId] = useState<ItemId | null>(null);
  const [savingById, setSavingById] = useState<Record<ItemId, boolean>>({});
  const [pendingRemove, setPendingRemove] = useState<ItemId | null>(null);
  const [renameTarget, setRenameTarget] = useState<ItemId | null>(null);
  const [trashTarget, setTrashTarget] = useState<ItemId | null>(null);
  const closedRef = useRef<ClosedEntry[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => getViewMode());
  const [themeChoice, setThemeChoiceState] = useState<ThemeChoice>(() =>
    getThemeChoice(),
  );
  const [systemTheme, setSystemTheme] = useState<Theme>(() => resolveSystemTheme());
  const theme: Theme = themeChoice === "system" ? systemTheme : themeChoice;
  const [autoSave, setAutoSaveState] = useState<boolean>(() => getAutoSave());
  const [remoteImages, setRemoteImagesState] = useState<boolean>(() => getRemoteImages());
  const [spellcheck, setSpellcheckState] = useState<boolean>(() => getSpellcheck());
  const [editorFontSize, setEditorFontSizeState] = useState<number>(() =>
    getEditorFontSize(),
  );
  const [zoom, setZoomState] = useState<number>(() => getZoom());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToFocusRequest, setGoToFocusRequest] = useState(0);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    getSidebarWidth(),
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    getSidebarCollapsed(),
  );
  const [sidebarView, setSidebarView] = useState<SidebarView>("recents");
  const [searchItemId, setSearchItemId] = useState<ItemId | null>(null);
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchStatus, setSearchStatus] = useState<SearchStatus>(
    EMPTY_SEARCH_STATUS,
  );
  const [searchOptions, setSearchOptions] = useState<SearchOptions>(
    DEFAULT_SEARCH_OPTIONS,
  );
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceText, setReplaceText] = useState("");
  const [replaceFocusRequest, setReplaceFocusRequest] = useState(0);
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(() =>
    getWorkspaceRoot(),
  );
  const [workspaceSearchOptions, setWorkspaceSearchOptions] =
    useState<WorkspaceSearchOptions>(DEFAULT_WORKSPACE_SEARCH_OPTIONS);
  const [workspaceReplaceText, setWorkspaceReplaceText] = useState("");
  const [workspaceSearchScope, setWorkspaceSearchScope] =
    useState<WorkspaceSearchScope>(DEFAULT_WORKSPACE_SEARCH_SCOPE);
  const [workspaceSearchQuery, setWorkspaceSearchQuery] = useState("");
  const [workspaceSearchFiles, setWorkspaceSearchFiles] = useState<
    WorkspaceSearchFile[]
  >([]);
  const [workspaceSearchStatus, setWorkspaceSearchStatus] =
    useState<WorkspaceSearchStatus>("idle");
  const [workspaceSearchError, setWorkspaceSearchError] = useState<
    string | null
  >(null);
  const [workspaceSearchFocusRequest, setWorkspaceSearchFocusRequest] =
    useState(0);
  const [pendingLocation, setPendingLocation] =
    useState<PendingLocation | null>(null);

  const editorStatesRef = useRef<Map<ItemId, ItemSnapshot>>(new Map());
  const editorRef = useRef<EditorHandle>(null);
  const previewRef = useRef<PreviewHandle>(null);
  const pendingSaveRef = useRef<Map<ItemId, boolean>>(new Map());
  const itemsRef = useRef<RecentItem[]>([]);
  const activeIdRef = useRef<ItemId | null>(null);
  const sidebarWidthRef = useRef<number>(sidebarWidth);
  const activationSeqRef = useRef(0);
  const workspaceSearchSeqRef = useRef(0);
  const activeCounterRef = useRef(1);
  // Guards the external-change sweep: focus events arrive in bursts (and from two
  // sources), and one pass at a time is enough.
  const sweepingRef = useRef(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth;
  }, [sidebarWidth]);

  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion().then(setAppVersion, () => {});
  }, []);

  const updates = useUpdates(async () => {
    // Exiting in the middle of a save could leave a half-written file.
    if (Object.values(savingById).some(Boolean)) {
      throw new Error("A file is still being saved. Try again in a moment.");
    }
    await writeSession(
      buildSessionRecord(itemsRef.current, activeIdRef.current),
    );
  });

  function openReleasePage(version: string | null) {
    openUrl(releaseUrl(version)).catch(() => {
      setError("Couldn't open the release page in your browser.");
    });
  }

  const activeItem = items.find((t) => t.id === activeId) ?? null;
  const activeText = activeItem?.text ?? "";
  const activeLanguage: DocumentLanguage = activeItem
    ? resolveLanguage(activeItem.path, activeItem.languageOverride)
    : "markdown";
  const activeSaving =
    activeItem !== null && (savingById[activeItem.id] ?? false);
  // The data languages have no preview, whatever view mode is saved.
  const previewOnly = viewMode === "preview" && !isDataLanguage(activeLanguage);
  const saveEnabled = activeItem !== null && !activeSaving;
  const searchOpen = activeId !== null && searchItemId === activeId;
  const workspaceSearchOpen =
    !sidebarCollapsed && sidebarView === "workspaceSearch";
  const outlineOpen = !sidebarCollapsed && sidebarView === "outline";
  const filesOpen = !sidebarCollapsed && sidebarView === "files";
  const activeIsMarkdown = activeItem !== null && activeLanguage === "markdown";
  // Parsed only while the outline is on screen; it follows every keystroke.
  const outlineHeadings = useMemo(
    () => (outlineOpen && activeIsMarkdown ? markdownHeadings(activeText) : []),
    [outlineOpen, activeIsMarkdown, activeText],
  );

  const recentEntries = useMemo<RecentEntry[]>(
    () =>
      sortItems(items).map((t) => ({
        id: t.id,
        name: t.name,
        path: t.path,
        modified: isModified(t),
        unsaved: hasUnsavedWork(t),
        externallyChanged: t.external !== null,
      })),
    [items],
  );

  function nextActive(): number {
    return activeCounterRef.current++;
  }

  function bumpActive(id: ItemId) {
    const stamp = nextActive();
    setItems((list) =>
      list.map((t) => (t.id === id ? { ...t, lastActive: stamp } : t)),
    );
  }

  // Capture the outgoing item's editor state, and release its buffer when it's a
  // clean file (reloadable from disk). Modified/untitled items keep their buffer.
  function detachActive() {
    // Any switch invalidates an in-flight disk read: bumping the sequence here
    // (not only inside loadItemFromDisk) ensures a load started for a now-released
    // clean file can't resurrect its buffer after we've moved to another item.
    activationSeqRef.current++;
    const prevId = activeIdRef.current;
    if (prevId === null) return;
    editorRef.current?.clearSearch();
    setSearchItemId(null);
    setSearchStatus(EMPTY_SEARCH_STATUS);
    const prev = itemsRef.current.find((t) => t.id === prevId);
    const willRelease =
      prev != null && prev.kind === "file" && !hasUnsavedWork(prev);
    if (!willRelease && editorRef.current) {
      const previous = editorStatesRef.current.get(prevId);
      editorStatesRef.current.set(prevId, {
        state: editorRef.current.getState(),
        scrollSnapshot: editorRef.current.getScrollSnapshot(),
        previewScrollTop:
          previewRef.current?.getScrollTop() ??
          previous?.previewScrollTop ??
          0,
      });
    }
    if (willRelease) {
      editorStatesRef.current.delete(prevId);
      setItems((list) =>
        list.map((t) =>
          t.id === prevId
            ? {
                ...t,
                loaded: false,
                text: "",
                savedText: "",
                format: DEFAULT_FORMAT,
                savedFormat: DEFAULT_FORMAT,
                // No buffer left to compare against, so any disk bookkeeping is
                // meaningless — and a leftover flag would show a marker for a
                // file that will simply be re-read on its next activation.
                diskBaseline: null,
                external: null,
              }
            : t,
        ),
      );
    }
  }

  async function loadItemFromDisk(id: ItemId): Promise<void> {
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item || item.kind !== "file" || !item.path) return;
    const seq = ++activationSeqRef.current;
    const { result, stamp } = await openTextFileByPathWithStamp(item.path);
    if (seq !== activationSeqRef.current) return;
    if (result.kind === "ok") {
      setItems((list) =>
        list.map((t) =>
          t.id === id
            ? {
                ...t,
                loaded: true,
                text: result.content,
                savedText: result.content,
                format: result.format,
                savedFormat: result.format,
                name: result.name,
                diskBaseline: stamp,
                external: null,
              }
            : t,
        ),
      );
    } else {
      setError(
        result.kind === "error"
          ? result.message
          : "This file could not be opened.",
      );
      removeItemImmediate(id, false);
    }
  }

  /**
   * Take the disk version of a file the user was told had changed underneath
   * them. Replaces the buffer wholesale — the Editor rebuilds its state for a new
   * document, so undo history starts fresh rather than being able to pull the
   * pre-reload text back over content it never belonged to.
   */
  async function reloadItemFromDisk(id: ItemId): Promise<void> {
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item || item.kind !== "file" || !item.path) return;
    const seq = ++activationSeqRef.current;
    const { result, stamp } = await openTextFileByPathWithStamp(item.path);
    if (seq !== activationSeqRef.current) return;
    if (result.kind !== "ok") {
      // Unlike a lazy activation load, a failed reload must NOT drop the item:
      // its buffer can hold the only copy of the user's work. Report it and leave
      // the notice up so they can retry or keep their version.
      setError(
        result.kind === "error"
          ? result.message
          : "This file could not be reloaded.",
      );
      return;
    }
    setItems((list) =>
      list.map((t) =>
        t.id === id
          ? {
              ...t,
              loaded: true,
              text: result.content,
              savedText: result.content,
              format: result.format,
              savedFormat: result.format,
              name: result.name,
              diskBaseline: stamp,
              external: null,
            }
          : t,
      ),
    );
    setError(null);
  }

  /** Stop showing a notice without taking the disk version: remember the revision
      the user was shown, so the same one never interrupts them twice. */
  function acknowledgeExternalChange(id: ItemId) {
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item || item.external === null) return;
    const baseline = acknowledgedBaseline(item.external);
    setItems((list) =>
      list.map((t) =>
        t.id === id ? { ...t, external: null, diskBaseline: baseline } : t,
      ),
    );
  }

  /**
   * Compare every buffer we hold against its file on disk. Runs when the window
   * regains focus and when an item is activated — see lib/externalChange.ts for
   * why those two moments, and for the stat-then-read protocol.
   */
  async function checkOpenFilesAgainstDisk(): Promise<void> {
    if (sweepingRef.current) return;
    sweepingRef.current = true;
    try {
      const targets = itemsRef.current.filter(needsDiskCheck);
      for (const item of targets) {
        const outcome = await checkForExternalChange(
          { stat: statTextFile, read: openTextFileByPath },
          {
            // needsDiskCheck already established the path.
            path: item.path!,
            savedText: item.savedText,
            diskBaseline: item.diskBaseline,
          },
        );
        setItems((list) =>
          list.map((t) => {
            if (t.id !== item.id) return t;
            if (!outcomeStillApplies(item, t)) return t;
            return outcome.kind === "unchanged"
              ? { ...t, diskBaseline: outcome.baseline }
              : { ...t, external: outcome.change };
          }),
        );
      }
    } finally {
      sweepingRef.current = false;
    }
  }

  async function activateItem(id: ItemId): Promise<void> {
    if (activeIdRef.current === id) return;
    detachActive();
    const target = itemsRef.current.find((t) => t.id === id);
    if (!target) return;
    setActiveId(id);
    activeIdRef.current = id;
    // Selecting an item must NOT reorder the list — a recent stays where it is
    // until it's actually modified. The promotion to the top happens in
    // updateActiveItemText, only on the first (clean → dirty) edit.
    if (target.kind === "file" && !target.loaded) {
      await loadItemFromDisk(id);
    } else if (target.kind === "file") {
      // A buffer we kept (a modified file) can have gone stale since it was last
      // looked at; say so now rather than waiting for the next focus.
      await checkOpenFilesAgainstDisk();
    }
  }

  useLayoutEffect(() => {
    if (activeId === null) return;
    const snapshot = editorStatesRef.current.get(activeId);
    if (snapshot) {
      if (editorRef.current) {
        editorRef.current.setState(snapshot.state);
        editorRef.current.applyScrollSnapshot(snapshot.scrollSnapshot);
      }
      previewRef.current?.setScrollTop(snapshot.previewScrollTop);
    } else {
      previewRef.current?.setScrollTop(0);
    }
  }, [activeId]);

  // A result can activate a lazily loaded file. Wait one frame after React has
  // delivered the new document to CodeMirror, then place the caret at the
  // matching source line and bring it into view.
  useEffect(() => {
    const location = pendingLocation;
    if (
      location === null ||
      activeItem?.id !== location.itemId ||
      !activeItem.loaded
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const pane = previewOnly ? previewRef.current : editorRef.current;
      pane?.revealLine(location.lineNumber);
      setPendingLocation((current) =>
        current === location ? null : current,
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [
    activeItem?.id,
    activeItem?.loaded,
    activeText,
    pendingLocation,
    previewOnly,
  ]);

  // Prune per-item bookkeeping for items no longer in the list.
  useEffect(() => {
    const ids = new Set(items.map((t) => t.id));
    for (const key of Array.from(editorStatesRef.current.keys())) {
      if (!ids.has(key)) editorStatesRef.current.delete(key);
    }
    for (const key of Array.from(pendingSaveRef.current.keys())) {
      if (!ids.has(key)) pendingSaveRef.current.delete(key);
    }
  }, [items]);

  // --- Mount: subscribe to OS file routing, restore the session, drain pending. ---
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    (async () => {
      unlisten = await subscribeToOpenFiles((paths) => {
        void openPaths(paths);
      });
      if (cancelled) {
        unlisten();
        return;
      }

      const session = await loadSession();
      if (cancelled) return;

      const count = session.items.length;
      const restored: RecentItem[] = session.items
        .map((s, i): RecentItem => {
          const stamp = count - i;
          if (s.kind === "untitled") {
            const text = s.text ?? "";
            const savedText = s.saved_text ?? "";
            return {
              id: nextItemId(),
              kind: "untitled",
              path: null,
              name: s.name || "Untitled-1",
              loaded: true,
              text,
              savedText,
              format: asTextFormat(s.format),
              savedFormat: asTextFormat(s.saved_format),
              lastActive: stamp,
              languageOverride: asDocumentLanguage(s.language),
              diskBaseline: null,
              external: null,
            };
          }
          const path = s.path ?? "";
          const name = s.name || basename(path);
          if (s.dirty && s.text != null) {
            return {
              id: nextItemId(),
              kind: "file",
              path,
              name,
              loaded: true,
              text: s.text,
              savedText: s.saved_text ?? "",
              format: asTextFormat(s.format),
              savedFormat: asTextFormat(s.saved_format),
              lastActive: stamp,
              languageOverride: asDocumentLanguage(s.language),
              // Stamps are not persisted, so a restored draft starts with an
              // unknown baseline. That is what makes the first check read and
              // compare bytes — which is exactly how a file edited while markpad
              // was closed gets reported.
              diskBaseline: null,
              external: null,
            };
          }
          return {
            id: nextItemId(),
            kind: "file",
            path,
            name,
            loaded: false,
            text: "",
            savedText: "",
            format: DEFAULT_FORMAT,
            savedFormat: DEFAULT_FORMAT,
            lastActive: stamp,
            languageOverride: asDocumentLanguage(s.language),
            diskBaseline: null,
            external: null,
          };
        })
        .filter((t) => t.kind === "untitled" || (t.path?.length ?? 0) > 0);

      activeCounterRef.current = count + 1;

      let initialActiveId: ItemId | null = null;
      const idx = session.active_index;
      if (idx !== null && idx >= 0 && idx < restored.length) {
        initialActiveId = restored[idx].id;
      }
      if (initialActiveId === null && restored.length > 0) {
        initialActiveId = restored[0].id;
      }

      // Enforce the 50-item cap on restore as well (e.g. a migrated v1 session
      // carrying more tabs), protecting the active item and any modified drafts.
      const capped = capList(restored, initialActiveId ?? "", initialActiveId);
      setItems(capped);
      itemsRef.current = capped;
      setActiveId(initialActiveId);
      activeIdRef.current = initialActiveId;

      if (initialActiveId !== null) {
        const act = capped.find((t) => t.id === initialActiveId);
        if (act && act.kind === "file" && !act.loaded) {
          await loadItemFromDisk(initialActiveId);
        }
      }

      const pending = await getPendingFiles();
      if (cancelled) return;
      if (pending.length > 0) {
        await openPaths(pending);
      }
    })();

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setWindowTitle(activeItem?.name ?? null);
  }, [activeId, activeItem?.name]);

  // --- Persist the recents list (+ drafts) on any change. ---
  useEffect(() => {
    const handle = setTimeout(() => {
      void saveSession(buildSessionRecord(itemsRef.current, activeIdRef.current));
    }, SESSION_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [items, activeId]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // "System" follows the OS appearance as it changes.
  useEffect(() => {
    if (themeChoice !== "system") return;
    const query = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query) return;
    const update = () => setSystemTheme(query.matches ? "dark" : "light");
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [themeChoice]);

  // Zoom scales the whole window, as in a browser.
  useEffect(() => {
    try {
      getCurrentWebview()
        .setZoom(zoom)
        .catch(() => {});
    } catch {
      // Not running in Tauri.
    }
  }, [zoom]);

  // --- Auto-save (files with a path only; never auto-Save-As an untitled draft). ---
  // Every file with unsaved edits is covered, not just the active one: switching
  // to another file inside the debounce window must not leave the one just
  // edited unsaved until it is visited again.
  useEffect(() => {
    if (!autoSave) return;
    const due = items.filter(
      (t) =>
        t.kind === "file" &&
        t.path !== null &&
        t.loaded &&
        hasUnsavedWork(t) &&
        !savingById[t.id] &&
        // Hold off while an outside edit is waiting on the user: auto-saving
        // here would overwrite it before they had a chance to look. Answering
        // the notice either way — reload, or keep my version — releases it.
        t.external === null,
    );
    if (due.length === 0) return;
    const handle = setTimeout(() => {
      for (const t of due) void performSave(t.id);
    }, AUTO_SAVE_DEBOUNCE_MS);
    return () => clearTimeout(handle);
    // performSave reads latest state via refs; intentionally not in deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, autoSave, savingById]);

  function updateActiveItemText(next: string) {
    const id = activeIdRef.current;
    if (id === null) return;
    const cur = itemsRef.current.find((t) => t.id === id);
    setItems((list) =>
      list.map((t) => (t.id === id ? { ...t, text: next } : t)),
    );
    // Clean file just became dirty → promote it to the top of the modified tier.
    if (
      cur &&
      cur.kind === "file" &&
      !hasUnsavedWork(cur) &&
      next !== cur.savedText
    ) {
      bumpActive(id);
    }
  }

  function handleNewFile() {
    detachActive();
    const label = makeUntitledLabel(itemsRef.current);
    const stamp = nextActive();
    const id = nextItemId();
    const newItem: RecentItem = {
      id,
      kind: "untitled",
      path: null,
      name: label,
      loaded: true,
      text: "",
      savedText: "",
      format: DEFAULT_FORMAT,
      savedFormat: DEFAULT_FORMAT,
      lastActive: stamp,
      languageOverride: null,
      diskBaseline: null,
      external: null,
    };
    const prevActive = activeIdRef.current;
    setItems((prev) => capList([...prev, newItem], id, prevActive));
    setActiveId(id);
    activeIdRef.current = id;
    setError(null);
  }

  async function handleOpenFile() {
    const result = await openTextFile();
    if (result.kind === "ok") {
      const existing = itemsRef.current.find((t) => t.path === result.path);
      if (existing) {
        await activateItem(existing.id);
        setError(null);
        return;
      }
      detachActive();
      const stamp = nextActive();
      const id = nextItemId();
      const newItem: RecentItem = {
        id,
        kind: "file",
        path: result.path,
        name: result.name,
        loaded: true,
        text: result.content,
        savedText: result.content,
        format: result.format,
        savedFormat: result.format,
        lastActive: stamp,
        languageOverride: null,
        diskBaseline: null,
        external: null,
      };
      const prevActive = activeIdRef.current;
      setItems((prev) => capList([...prev, newItem], id, prevActive));
      setActiveId(id);
      activeIdRef.current = id;
      setError(null);
    } else if (result.kind === "error") {
      setError(result.message);
    }
    // kind === "cancelled": no-op
  }

  // Add file references for OS-routed paths (pending/live). References are loaded
  // lazily; only the finally-activated item is read from disk here, so any read
  // error surfaces via loadItemFromDisk when that item becomes active.
  async function openPaths(paths: string[]): Promise<ItemId | null> {
    let lastId: ItemId | null = null;
    for (const path of paths) {
      const existing = itemsRef.current.find((t) => t.path === path);
      if (existing) {
        lastId = existing.id;
        continue;
      }
      const stamp = nextActive();
      const id = nextItemId();
      const newItem: RecentItem = {
        id,
        kind: "file",
        path,
        name: basename(path),
        loaded: false,
        text: "",
        savedText: "",
        format: DEFAULT_FORMAT,
        savedFormat: DEFAULT_FORMAT,
        lastActive: stamp,
        languageOverride: null,
        diskBaseline: null,
        external: null,
      };
      const prevActive = activeIdRef.current;
      const next = capList([...itemsRef.current, newItem], id, prevActive);
      itemsRef.current = next;
      setItems(next);
      lastId = id;
    }
    if (lastId !== null) {
      await activateItem(lastId);
    }
    return lastId;
  }

  // A link in the preview to another document. Checked first so a broken link
  // reports itself instead of leaving an unreadable item in the recents list.
  async function openLinkedDocument(path: string) {
    const stat = await statTextFile(path);
    if (stat.kind === "missing") {
      setError(`Could not open ${basename(path)}: the linked file does not exist.`);
      return;
    }
    if (stat.kind === "error") {
      setError(`Could not open ${basename(path)}: ${stat.message}`);
      return;
    }
    await openPaths([path]);
  }

  // Evict the least-recently-used clean files when over the cap. Modified items,
  // the freshly added item, and the active item are protected.
  function capList(
    list: RecentItem[],
    keepId: ItemId,
    activeItemId: ItemId | null,
  ): RecentItem[] {
    if (list.length <= MAX_ITEMS) return list;
    const removable = list
      .filter(
        (t) =>
          t.id !== keepId && t.id !== activeItemId && !isModified(t),
      )
      .sort((a, b) => a.lastActive - b.lastActive);
    const need = list.length - MAX_ITEMS;
    const removeIds = new Set(removable.slice(0, need).map((t) => t.id));
    if (removeIds.size === 0) return list;
    return list.filter((t) => !removeIds.has(t.id));
  }

  async function performSave(id: ItemId | null = activeId): Promise<boolean> {
    if (id === null) return false;
    if (savingById[id]) {
      pendingSaveRef.current.set(id, true);
      return false;
    }
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item) return false;
    setSavingById((prev) => ({ ...prev, [id]: true }));
    const outbound = item.text;
    const outboundFormat = item.format;
    const displayName = item.name;
    let success = false;
    if (item.kind === "untitled") {
      const language = resolveLanguage(item.path, item.languageOverride);
      const result = await saveTextFileAs(
        outbound,
        outboundFormat,
        `${item.name}.${defaultExtension(language)}`,
        language,
      );
      if (result.kind === "ok") {
        setItems((list) =>
          list.map((t) =>
            t.id === id
              ? {
                  ...t,
                  kind: "file",
                  path: result.path,
                  name: result.name,
                  savedText: outbound,
                  savedFormat: outboundFormat,
                  // A language-bearing extension is authoritative from here
                  // on; an extensionless/unknown path keeps the user's choice.
                  languageOverride: hasLanguageExtension(result.path)
                    ? null
                    : t.languageOverride,
                  diskBaseline: null,
                  external: null,
                }
              : t,
          ),
        );
        setError(null);
        success = true;
      } else if (result.kind === "error") {
        setError(`Could not save ${displayName}: ${result.message}`);
      }
      // cancelled: no-op
    } else if (item.path) {
      const result = await saveTextFile(item.path, outbound, outboundFormat);
      if (result.kind === "ok") {
        setItems((list) =>
          list.map((t) =>
            t.id === id
              ? {
                  ...t,
                  savedText: outbound,
                  savedFormat: outboundFormat,
                  // Our own write moves the stamp, so the old baseline is stale.
                  // Clearing it makes the next check read once and find the bytes
                  // it already expects — no notice, and no bookkeeping to get
                  // wrong. Clearing `external` records the user's intent when
                  // they saved over a reported change: their version wins.
                  diskBaseline: null,
                  external: null,
                }
              : t,
          ),
        );
        setError(null);
        success = true;
      } else {
        setError(`Could not save ${displayName}: ${result.message}`);
      }
    }
    setSavingById((prev) => ({ ...prev, [id]: false }));
    if (pendingSaveRef.current.get(id)) {
      pendingSaveRef.current.set(id, false);
      queueMicrotask(() => {
        void performSave(id);
      });
    }
    return success;
  }

  function handleSave() {
    void performSave();
  }

  /** @param remember offer the items to Reopen closed afterwards; off when the
      file is gone (it failed to load, or was moved to the trash). */
  function removeItemsImmediate(ids: ItemId[], remember = true) {
    if (ids.length === 0) return;
    const doomed = new Set(ids);
    if (remember) {
      for (const t of itemsRef.current) {
        if (!doomed.has(t.id)) continue;
        if (t.kind === "file" && t.path) {
          closedRef.current.push({ kind: "file", path: t.path });
        } else if (t.kind === "untitled" && t.text !== "") {
          closedRef.current.push({
            kind: "untitled",
            name: t.name,
            text: t.text,
            format: t.format,
            languageOverride: t.languageOverride,
          });
        }
      }
      closedRef.current = closedRef.current.slice(-MAX_CLOSED);
    }
    const activeWasRemoved =
      activeIdRef.current !== null && doomed.has(activeIdRef.current);
    const displayed = sortItems(itemsRef.current);
    const next = itemsRef.current.filter((t) => !doomed.has(t.id));
    for (const id of doomed) {
      editorStatesRef.current.delete(id);
      pendingSaveRef.current.delete(id);
    }
    itemsRef.current = next;
    setItems(next);
    setSavingById((prev) => {
      const out = { ...prev };
      for (const id of doomed) delete out[id];
      return out;
    });
    if (activeWasRemoved) {
      editorRef.current?.clearSearch();
      setSearchItemId(null);
      setSearchStatus(EMPTY_SEARCH_STATUS);
      // Fall through to the closest survivor in display order: down first, then
      // up — a batch close can wipe out several neighbours at once.
      const idx = displayed.findIndex((t) => t.id === activeIdRef.current);
      let neighbor: RecentItem | null = null;
      for (let i = idx + 1; i < displayed.length && !neighbor; i++) {
        if (!doomed.has(displayed[i].id)) neighbor = displayed[i];
      }
      for (let i = idx - 1; i >= 0 && !neighbor; i--) {
        if (!doomed.has(displayed[i].id)) neighbor = displayed[i];
      }
      const neighborId = neighbor?.id ?? null;
      setActiveId(neighborId);
      activeIdRef.current = neighborId;
      if (neighbor && neighbor.kind === "file" && !neighbor.loaded) {
        void loadItemFromDisk(neighbor.id);
      }
    }
    setPendingRemove((prev) => (prev !== null && doomed.has(prev) ? null : prev));
  }

  function removeItemImmediate(id: ItemId, remember = true) {
    removeItemsImmediate([id], remember);
  }

  function handleRemove(id: ItemId) {
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item) return;
    if (hasUnsavedWork(item)) {
      setPendingRemove(id);
      return;
    }
    removeItemImmediate(id);
  }

  // Bulk close from the recents context menu. The menu already excludes items
  // with unsaved work; re-checking here keeps that guarantee local to the owner
  // of the buffers, so no batch can ever drop a draft silently.
  function handleRemoveMany(ids: ItemId[]) {
    const safe = ids.filter((id) => {
      const item = itemsRef.current.find((t) => t.id === id);
      return item != null && !hasUnsavedWork(item);
    });
    removeItemsImmediate(safe);
  }

  /**
   * Save the active document under a new path; it then refers to that file.
   * An untitled draft takes the ordinary first-save route.
   */
  async function handleSaveAs() {
    const item = activeItem;
    if (item === null) return;
    if (item.kind === "untitled" || item.path === null) {
      void performSave(item.id);
      return;
    }
    const language = resolveLanguage(item.path, item.languageOverride);
    const picked = await pickSavePath(item.path, language);
    if (picked.kind === "cancelled") return;
    if (picked.kind === "error") {
      setError(picked.message);
      return;
    }
    const path = picked.path;
    if (path === item.path) {
      void performSave(item.id);
      return;
    }
    const other = itemsRef.current.find((t) => t.path === path && t.id !== item.id);
    if (other && hasUnsavedWork(other)) {
      setError(
        `${other.name} is open with unsaved changes. Save or close it before saving over it.`,
      );
      return;
    }
    const current = itemsRef.current.find((t) => t.id === item.id);
    if (!current) return;
    const outbound = current.text;
    const outboundFormat = current.format;
    setSavingById((prev) => ({ ...prev, [item.id]: true }));
    const result = await saveTextFile(path, outbound, outboundFormat);
    setSavingById((prev) => ({ ...prev, [item.id]: false }));
    if (result.kind === "error") {
      setError(`Could not save ${basename(path)}: ${result.message}`);
      return;
    }
    // The file now on disk at that path is this document; an older clean item
    // for it would only show stale content.
    if (other) removeItemImmediate(other.id, false);
    setItems((list) =>
      list.map((t) =>
        t.id === item.id
          ? {
              ...t,
              path,
              name: basename(path),
              savedText: outbound,
              savedFormat: outboundFormat,
              languageOverride: hasLanguageExtension(path) ? null : t.languageOverride,
              diskBaseline: null,
              external: null,
            }
          : t,
      ),
    );
    setError(null);
  }

  /** Save every file with unsaved edits. Untitled drafts are left alone: each
      would open a dialog. */
  async function handleSaveAll() {
    const due = itemsRef.current.filter(
      (t) => t.kind === "file" && t.path !== null && t.loaded && hasUnsavedWork(t),
    );
    for (const t of due) await performSave(t.id);
  }

  async function handleRenameConfirm(newName: string) {
    const id = renameTarget;
    setRenameTarget(null);
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item || newName === item.name) return;
    if (/[\\/]/.test(newName)) {
      setError("A file name cannot contain / or \\.");
      return;
    }
    if (item.kind === "untitled" || item.path === null) {
      setItems((list) => list.map((t) => (t.id === item.id ? { ...t, name: newName } : t)));
      return;
    }
    const path = joinName(dirname(item.path), newName);
    const result = await renamePath(item.path, path);
    if (result.kind === "error") {
      setError(`Could not rename ${item.name}: ${result.message}`);
      return;
    }
    setItems((list) =>
      list.map((t) =>
        t.id === item.id
          ? { ...t, path, name: newName, diskBaseline: null, external: null }
          : t,
      ),
    );
    setError(null);
  }

  async function handleTrashConfirm() {
    const id = trashTarget;
    setTrashTarget(null);
    const item = itemsRef.current.find((t) => t.id === id);
    if (!item || item.path === null) return;
    const result = await trashPath(item.path);
    if (result.kind === "error") {
      setError(result.message);
      return;
    }
    removeItemImmediate(item.id, false);
    setError(null);
  }

  async function handleReopenClosed() {
    const entry = closedRef.current.pop();
    if (!entry) return;
    if (entry.kind === "file") {
      const stat = await statTextFile(entry.path);
      if (stat.kind !== "ok") {
        setError(`Could not reopen ${basename(entry.path)}: it no longer exists.`);
        return;
      }
      await openPaths([entry.path]);
      return;
    }
    detachActive();
    const id = nextItemId();
    const restored: RecentItem = {
      id,
      kind: "untitled",
      path: null,
      name: itemsRef.current.some((t) => t.name === entry.name)
        ? makeUntitledLabel(itemsRef.current)
        : entry.name,
      loaded: true,
      text: entry.text,
      savedText: "",
      format: entry.format,
      savedFormat: entry.format,
      lastActive: nextActive(),
      languageOverride: entry.languageOverride,
      diskBaseline: null,
      external: null,
    };
    const prevActive = activeIdRef.current;
    setItems((prev) => capList([...prev, restored], id, prevActive));
    setActiveId(id);
    activeIdRef.current = id;
  }

  function handleCloseActive() {
    if (activeIdRef.current !== null) handleRemove(activeIdRef.current);
  }

  /** Move through the recents list in display order, wrapping around. */
  function handleCycle(step: 1 | -1) {
    const displayed = sortItems(itemsRef.current);
    if (displayed.length < 2) return;
    const index = displayed.findIndex((t) => t.id === activeIdRef.current);
    const next = displayed[(index + step + displayed.length) % displayed.length];
    void activateItem(next.id);
  }

  /** Files dropped on the window: images are linked into the Markdown being
      edited, everything else is opened. */
  async function handleDrop(paths: string[]) {
    const item = itemsRef.current.find((t) => t.id === activeIdRef.current);
    const markdownTarget =
      item != null &&
      resolveLanguage(item.path, item.languageOverride) === "markdown" &&
      !(viewMode === "preview");
    const images = markdownTarget ? paths.filter(isImagePath) : [];
    const others = paths.filter((p) => !images.includes(p));
    if (images.length > 0 && item) {
      const links = images.map((p) => {
        const relative = item.path ? relativeTo(item.path, p) : null;
        const alt = basename(p).replace(/\.[^.]+$/, "");
        return `![${alt}](${linkDestination(relative ?? p)})`;
      });
      editorRef.current?.insertText(links.join("\n"));
    }
    if (others.length > 0) await openPaths(others);
  }

  async function handlePasteImage(image: Blob): Promise<string | null> {
    const item = itemsRef.current.find((t) => t.id === activeIdRef.current);
    if (!item?.path) {
      setError("Save this document first: pasted images are stored next to it.");
      return null;
    }
    const result = await savePastedImage(item.path, image);
    if (result.kind === "error") {
      setError(result.message);
      return null;
    }
    return `![](${linkDestination(result.path)})`;
  }

  async function handleConfirmSave() {
    if (pendingRemove === null) return;
    const id = pendingRemove;
    const ok = await performSave(id);
    if (!ok) {
      setPendingRemove(null);
      return;
    }
    removeItemImmediate(id);
    setPendingRemove(null);
  }

  function handleConfirmDiscard() {
    if (pendingRemove === null) return;
    removeItemImmediate(pendingRemove);
    setPendingRemove(null);
  }

  function handleConfirmCancel() {
    setPendingRemove(null);
  }

  // The pane that owns the search: the preview when it is alone, otherwise the
  // editor.
  function searchPane(): EditorHandle | PreviewHandle | null {
    return previewOnly ? previewRef.current : editorRef.current;
  }

  function handleSetViewMode(mode: ViewMode) {
    const toPreview = mode === "preview";
    const movesSearch =
      searchOpen &&
      !isDataLanguage(activeLanguage) &&
      toPreview !== previewOnly;
    if (!movesSearch) {
      setViewMode(mode);
      persistViewMode(mode);
      return;
    }
    // The search changes panes: pick it up again near the same source line. The
    // new pane has to be on screen first, hence the synchronous render.
    const line = searchPane()?.getSearchLine() ?? undefined;
    flushSync(() => setViewMode(mode));
    persistViewMode(mode);
    const pane = toPreview ? previewRef.current : editorRef.current;
    setSearchStatus(
      pane?.search(searchQuery, line, searchOptions) ?? EMPTY_SEARCH_STATUS,
    );
  }

  function handleOpenSearch() {
    if (activeItem === null) return;
    const pane = searchPane();
    const selected = searchOpen ? "" : (pane?.getSelectedText() ?? "");
    const nextQuery =
      selected.length <= 200 && !selected.includes("\n")
        ? selected || searchQuery
        : searchQuery;
    setSearchQuery(nextQuery);
    setSearchStatus(
      pane?.search(nextQuery, undefined, searchOptions) ?? EMPTY_SEARCH_STATUS,
    );
    setSearchItemId(activeItem.id);
    setSearchFocusRequest((request) => request + 1);
  }

  function handleOpenReplace() {
    if (activeItem === null) return;
    handleOpenSearch();
    setReplaceOpen(true);
    // After the find field took focus, move it on to the replace field.
    setReplaceFocusRequest((request) => request + 1);
  }

  function handleSearchQueryChange(next: string) {
    setSearchQuery(next);
    setSearchStatus(
      searchPane()?.search(next, undefined, searchOptions) ??
        EMPTY_SEARCH_STATUS,
    );
  }

  function handleSearchOptionsChange(next: SearchOptions) {
    setSearchOptions(next);
    setSearchStatus(
      searchPane()?.search(searchQuery, undefined, next) ??
        EMPTY_SEARCH_STATUS,
    );
  }

  // Replacing always happens in the editor: it is the source. (The search bar
  // disables it while only the preview is showing.)
  function handleReplace() {
    if (previewOnly) return;
    setSearchStatus(
      editorRef.current?.replace(replaceText) ?? EMPTY_SEARCH_STATUS,
    );
  }

  function handleReplaceAll() {
    if (previewOnly) return;
    editorRef.current?.replaceAll(replaceText);
    setSearchStatus(
      editorRef.current?.search(searchQuery, undefined, searchOptions) ??
        EMPTY_SEARCH_STATUS,
    );
  }

  function handleFindNext() {
    setSearchStatus(searchPane()?.findNext() ?? EMPTY_SEARCH_STATUS);
  }

  function handleFindPrevious() {
    setSearchStatus(searchPane()?.findPrevious() ?? EMPTY_SEARCH_STATUS);
  }

  function handleCloseSearch() {
    editorRef.current?.clearSearch();
    setSearchItemId(null);
    setSearchStatus(EMPTY_SEARCH_STATUS);
    searchPane()?.focus();
  }

  function handleOpenWorkspaceSearch() {
    setSidebarView("workspaceSearch");
    if (sidebarCollapsed) {
      setSidebarCollapsed(false);
      persistSidebarCollapsed(false);
    }
    setWorkspaceSearchFocusRequest((request) => request + 1);
  }

  function handleCloseWorkspaceSearch() {
    setSidebarView("recents");
  }

  function handleToggleOutline() {
    if (outlineOpen) {
      setSidebarView("recents");
      return;
    }
    setSidebarView("outline");
    if (sidebarCollapsed) {
      setSidebarCollapsed(false);
      persistSidebarCollapsed(false);
    }
  }

  // Jump to a heading picked in the outline, placing it at the top of the view
  // so its section reads downward. In split view the preview follows the
  // editor through scroll sync.
  function handleOutlineSelect(line: number) {
    if (viewMode === "preview") {
      previewRef.current?.scrollToSyncLine(line);
    } else {
      editorRef.current?.revealLine(line, "start");
    }
  }

  async function handleChooseWorkspaceRoot() {
    const result = await openWorkspaceFolder();
    if (result.kind === "cancelled") return;
    if (result.kind === "error") {
      setWorkspaceSearchError(result.message);
      return;
    }

    workspaceSearchSeqRef.current++;
    setWorkspaceRoot(result.path);
    persistWorkspaceRoot(result.path);
    setWorkspaceSearchFiles([]);
    setWorkspaceSearchStatus("idle");
    setWorkspaceSearchError(null);
    setWorkspaceSearchFocusRequest((request) => request + 1);
  }

  function handleWorkspaceSearchScopeChange(next: WorkspaceSearchScope) {
    if (next === workspaceSearchScope) return;
    workspaceSearchSeqRef.current++;
    setWorkspaceSearchScope(next);
    setWorkspaceSearchFiles([]);
    setWorkspaceSearchStatus("idle");
    setWorkspaceSearchError(null);
    setWorkspaceSearchFocusRequest((request) => request + 1);
  }

  // Results follow the query and options (see the debounced effect below);
  // the previous results stay up until the new ones arrive.
  function handleWorkspaceSearchQueryChange(next: string) {
    setWorkspaceSearchQuery(next);
    if (next.trim() === "") {
      workspaceSearchSeqRef.current++;
      setWorkspaceSearchFiles([]);
      setWorkspaceSearchStatus("idle");
      setWorkspaceSearchError(null);
    }
  }

  function handleToggleFiles() {
    if (filesOpen) {
      setSidebarView("recents");
      return;
    }
    setSidebarView("files");
    if (sidebarCollapsed) {
      setSidebarCollapsed(false);
      persistSidebarCollapsed(false);
    }
  }

  /**
   * Replace every match in every file in the results. Nothing is written: the
   * changed files open (or update) as unsaved documents, to be reviewed and
   * saved — Save all does them at once.
   */
  async function handleWorkspaceReplaceAll() {
    const query = workspaceSearchQuery.trim();
    if (query === "") return;
    const options = workspaceSearchOptions;
    const replacement = workspaceReplaceText;
    for (const file of workspaceSearchFiles) {
      const existing =
        itemsRef.current.find((t) => t.id === file.itemId) ??
        (file.path ? itemsRef.current.find((t) => t.path === file.path) : undefined);

      if (existing && existing.id === activeIdRef.current && editorRef.current) {
        // Through the editor, so the change is one undoable edit.
        editorRef.current.search(query, undefined, options);
        editorRef.current.replaceAll(replacement);
        if (!searchOpen) editorRef.current.clearSearch();
        continue;
      }

      let base: { text: string; savedText: string; format: TextFormat; savedFormat: TextFormat };
      if (existing?.loaded) {
        base = existing;
      } else {
        const path = existing?.path ?? file.path;
        if (!path) continue;
        const read = await openTextFileByPath(path);
        if (read.kind !== "ok") continue;
        base = { text: read.content, savedText: read.content, format: read.format, savedFormat: read.format };
      }
      const { text, count } = replaceInText(base.text, query, options, replacement);
      if (count === 0) continue;

      if (existing) {
        // A kept editor state would show the text from before the replace.
        editorStatesRef.current.delete(existing.id);
        setItems((list) =>
          list.map((t) =>
            t.id === existing.id
              ? { ...t, ...base, text, loaded: true, lastActive: nextActive() }
              : t,
          ),
        );
      } else if (file.path) {
        const item: RecentItem = {
          id: nextItemId(),
          kind: "file",
          path: file.path,
          name: file.name,
          loaded: true,
          ...base,
          text,
          lastActive: nextActive(),
          languageOverride: null,
          diskBaseline: null,
          external: null,
        };
        itemsRef.current = [...itemsRef.current, item];
        setItems((list) => [...list, item]);
      }
    }
    void handleRunWorkspaceSearch();
  }

  async function handleRunWorkspaceSearch() {
    const query = workspaceSearchQuery.trim();
    if (query.length === 0) return;

    const options = workspaceSearchOptions;
    if (workspaceSearchScope === "openFiles") {
      const openItems = itemsRef.current;
      if (openItems.length === 0) return;

      const sequence = ++workspaceSearchSeqRef.current;
      setWorkspaceSearchStatus("searching");
      setWorkspaceSearchError(null);
      const sources = (
        await Promise.all(
          openItems.map(
            async (item): Promise<OpenFileSearchSource | null> => {
              if (item.loaded) {
                return {
                  itemId: item.id,
                  name: item.name,
                  path: item.path,
                  content: item.text,
                };
              }
              if (item.path === null) return null;
              const result = await openTextFileByPath(item.path);
              return result.kind === "ok"
                ? {
                    itemId: item.id,
                    name: item.name,
                    path: item.path,
                    content: result.content,
                  }
                : null;
            },
          ),
        )
      ).filter((source): source is OpenFileSearchSource => source !== null);
      if (sequence !== workspaceSearchSeqRef.current) return;

      setWorkspaceSearchFiles(searchOpenFiles(sources, query, options));
      setWorkspaceSearchStatus("complete");
      return;
    }

    const rootPath = workspaceRoot;
    if (rootPath === null) return;

    const sequence = ++workspaceSearchSeqRef.current;
    setWorkspaceSearchStatus("searching");
    setWorkspaceSearchError(null);
    const result = await searchWorkspace(rootPath, query, options);
    if (sequence !== workspaceSearchSeqRef.current) return;

    if (result.kind === "ok") {
      setWorkspaceSearchFiles(result.files);
      setWorkspaceSearchStatus("complete");
    } else {
      setWorkspaceSearchFiles([]);
      setWorkspaceSearchStatus("idle");
      setWorkspaceSearchError(result.message);
    }
  }

  async function handleWorkspaceSearchResult(
    file: WorkspaceSearchFile,
    lineNumber: number,
  ) {
    let openedId = file.itemId ?? null;
    if (openedId !== null) {
      await activateItem(openedId);
    } else if (file.path !== null) {
      openedId = await openPaths([file.path]);
    }
    if (openedId !== null) {
      setPendingLocation({ itemId: openedId, lineNumber });
    }
  }

  function handleSetLanguage(language: DocumentLanguage) {
    const id = activeIdRef.current;
    if (id === null) return;
    setItems((list) =>
      list.map((t) =>
        t.id === id ? { ...t, languageOverride: language } : t,
      ),
    );
  }

  // Encoding / BOM / line endings from the status bar. Like an edit, it makes
  // the item unsaved; the next save writes the file in the new form.
  function handleSetFormat(format: TextFormat) {
    const id = activeIdRef.current;
    if (id === null) return;
    setItems((list) =>
      list.map((t) => (t.id === id ? { ...t, format } : t)),
    );
  }

  function handleOpenGoTo() {
    if (activeItem === null) return;
    setGoToOpen(true);
    setGoToFocusRequest((request) => request + 1);
  }

  function handleToggleTheme() {
    handleSettingChange("theme", theme === "light" ? "dark" : "light");
  }

  const settings: Settings = {
    theme: themeChoice,
    autoSave,
    spellcheck,
    fontSize: editorFontSize,
    zoom,
    remoteImages,
    updateCheck: updates.autoCheck,
  };

  function handleSettingChange<K extends keyof Settings>(key: K, value: Settings[K]) {
    const v = value as never;
    switch (key) {
      case "theme":
        setThemeChoiceState(v);
        persistThemeChoice(v);
        break;
      case "autoSave":
        handleToggleAutoSave(v);
        break;
      case "spellcheck":
        setSpellcheckState(v);
        persistSpellcheck(v);
        break;
      case "fontSize":
        setEditorFontSizeState(v);
        persistEditorFontSize(v);
        break;
      case "zoom":
        setZoomState(v);
        persistZoom(v);
        break;
      case "remoteImages":
        setRemoteImagesState(v);
        persistRemoteImages(v);
        break;
      case "updateCheck":
        updates.setAutoCheck(v);
        break;
    }
  }

  function handleZoom(direction: 1 | -1 | 0) {
    handleSettingChange("zoom", direction === 0 ? 1 : stepZoom(zoom, direction));
  }

  // --- Export, copy as HTML, print. Markdown only. ---
  function exportSource() {
    const item = activeItem;
    if (!item || !item.loaded) return null;
    if (!activeIsMarkdown) {
      setError("Export works for Markdown documents.");
      return null;
    }
    return {
      item,
      target: { documentPath: item.path, allowRemoteImages: remoteImages },
    };
  }

  async function handleExportHtml() {
    const source = exportSource();
    if (!source) return;
    const { item, target } = source;
    const stem = printFileName(item.name);
    const defaultPath = item.path ? joinName(dirname(item.path), `${stem}.html`) : `${stem}.html`;
    const picked = await pickExportPath(defaultPath);
    if (picked.kind === "error") {
      setError(picked.message);
      return;
    }
    if (picked.kind !== "ok") return;
    const html = await exportHtmlDocument(item.text, stem, {
      ...target,
      exportPath: picked.path,
    });
    const saved = await saveTextFile(picked.path, html, DEFAULT_FORMAT);
    if (saved.kind === "error") setError(saved.message);
  }

  async function handleCopyHtml() {
    const source = exportSource();
    if (!source) return;
    try {
      const html = await clipboardHtml(source.item.text, source.target);
      await writeHtml(html, source.item.text);
    } catch (err) {
      console.warn("Copy as HTML failed:", err);
      setError("Could not copy to the clipboard.");
    }
  }

  async function handlePrint() {
    const source = exportSource();
    if (!source) return;
    await preparePrint(source.item.text, source.target);
    const previousTitle = document.title;
    // The title is what the print dialog suggests as the PDF's name.
    document.title = printFileName(source.item.name);
    try {
      await printDocument();
    } catch {
      window.print();
    } finally {
      document.title = previousTitle;
    }
  }

  async function handleEditCommand(command: "undo" | "redo" | "cut" | "copy" | "paste" | "select-all") {
    const editor = editorRef.current;
    const inEditor =
      editor !== null && document.activeElement?.closest(".cm-editor") !== null;
    if (command === "cut" || command === "copy") {
      document.execCommand(command);
    } else if (command === "paste") {
      try {
        const text = await readText();
        if (inEditor) editor.insertText(text);
        else document.execCommand("insertText", false, text);
      } catch {
        // Empty clipboard or no text on it.
      }
    } else if (inEditor || !(document.activeElement instanceof HTMLInputElement)) {
      editor?.runEdit(command === "select-all" ? "selectAll" : command);
    } else {
      document.execCommand(command === "select-all" ? "selectAll" : command);
    }
  }

  function handleMenuCommand(command: MenuCommand) {
    switch (command) {
      case "new": return handleNewFile();
      case "open": return void handleOpenFile();
      case "open-folder":
        void handleChooseWorkspaceRoot().then(() => {
          setSidebarView("files");
          setSidebarCollapsed(false);
          persistSidebarCollapsed(false);
        });
        return;
      case "reopen-closed": return void handleReopenClosed();
      case "save": return handleSave();
      case "save-as": return void handleSaveAs();
      case "save-all": return void handleSaveAll();
      case "export-html": return void handleExportHtml();
      case "copy-html": return void handleCopyHtml();
      case "print": return void handlePrint();
      case "close-file": return handleCloseActive();
      case "settings": return setSettingsOpen(true);
      case "undo":
      case "redo":
      case "cut":
      case "copy":
      case "paste":
      case "select-all":
        return void handleEditCommand(command);
      case "find": return handleOpenSearch();
      case "replace": return handleOpenReplace();
      case "find-in-files": return handleOpenWorkspaceSearch();
      case "go-to-line": return handleOpenGoTo();
      case "view-editor": return handleSetViewMode("editor");
      case "view-split": return handleSetViewMode("split");
      case "view-preview": return handleSetViewMode("preview");
      case "toggle-files": return handleToggleFiles();
      case "toggle-outline": return handleToggleOutline();
      case "toggle-sidebar": return handleToggleSidebar();
      case "zoom-in": return handleZoom(1);
      case "zoom-out": return handleZoom(-1);
      case "zoom-reset": return handleZoom(0);
      case "toggle-theme": return handleToggleTheme();
      case "shortcuts": return setShortcutsOpen(true);
      case "check-updates": return updates.checkNow();
      case "release-notes": return openReleasePage(null);
      case "report-issue":
        openUrl(ISSUES_URL).catch(() => {});
        return;
    }
  }

  function handleToggleAutoSave(next: boolean) {
    setAutoSaveState(next);
    persistAutoSave(next);
  }

  function handleToggleSidebar() {
    setSidebarCollapsed((c) => {
      const next = !c;
      persistSidebarCollapsed(next);
      return next;
    });
  }

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidthRef.current;
    document.body.style.userSelect = "none";
    function onMove(ev: PointerEvent) {
      setSidebarWidth(clampWidth(startWidth + (ev.clientX - startX)));
    }
    function onUp() {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      persistSidebarWidth(sidebarWidthRef.current);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const handleSaveRef = useRef(handleSave);
  const handleMenuCommandRef = useRef(handleMenuCommand);
  const handleNewFileRef = useRef(handleNewFile);
  const handleOpenFileRef = useRef(handleOpenFile);
  const handleToggleSidebarRef = useRef(handleToggleSidebar);
  const handleOpenSearchRef = useRef(handleOpenSearch);
  const handleOpenReplaceRef = useRef(handleOpenReplace);
  const handleOpenGoToRef = useRef(handleOpenGoTo);
  const handleSaveAsRef = useRef(handleSaveAs);
  const handleSaveAllRef = useRef(handleSaveAll);
  const handleReopenClosedRef = useRef(handleReopenClosed);
  const handleCloseActiveRef = useRef(handleCloseActive);
  const handleCycleRef = useRef(handleCycle);
  const handleDropRef = useRef(handleDrop);
  const handleToggleFilesRef = useRef(handleToggleFiles);
  const handleOpenWorkspaceSearchRef = useRef(handleOpenWorkspaceSearch);
  const handleToggleOutlineRef = useRef(handleToggleOutline);
  const handleCloseSearchRef = useRef(handleCloseSearch);
  const checkAgainstDiskRef = useRef(checkOpenFilesAgainstDisk);

  useEffect(() => {
    handleSaveRef.current = handleSave;
    handleNewFileRef.current = handleNewFile;
    handleOpenFileRef.current = handleOpenFile;
    handleToggleSidebarRef.current = handleToggleSidebar;
    handleOpenSearchRef.current = handleOpenSearch;
    handleOpenReplaceRef.current = handleOpenReplace;
    handleOpenGoToRef.current = handleOpenGoTo;
    handleSaveAsRef.current = handleSaveAs;
    handleSaveAllRef.current = handleSaveAll;
    handleReopenClosedRef.current = handleReopenClosed;
    handleCloseActiveRef.current = handleCloseActive;
    handleCycleRef.current = handleCycle;
    handleDropRef.current = handleDrop;
    handleMenuCommandRef.current = handleMenuCommand;
    handleToggleFilesRef.current = handleToggleFiles;
    handleOpenWorkspaceSearchRef.current = handleOpenWorkspaceSearch;
    handleToggleOutlineRef.current = handleToggleOutline;
    handleCloseSearchRef.current = handleCloseSearch;
    checkAgainstDiskRef.current = checkOpenFilesAgainstDisk;
  });

  // --- Folder / open-file search follows typing, a moment after it pauses. ---
  const runWorkspaceSearchRef = useRef(handleRunWorkspaceSearch);
  useEffect(() => {
    runWorkspaceSearchRef.current = handleRunWorkspaceSearch;
  });
  useEffect(() => {
    if (!workspaceSearchOpen || workspaceSearchQuery.trim() === "") return;
    const handle = setTimeout(() => {
      void runWorkspaceSearchRef.current();
    }, 250);
    return () => clearTimeout(handle);
  }, [
    workspaceSearchOpen,
    workspaceSearchQuery,
    workspaceSearchOptions,
    workspaceSearchScope,
    workspaceRoot,
  ]);

  // --- The native menu. ---
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    void subscribeToMenu((command) => handleMenuCommandRef.current(command)).then((off) => {
      if (cancelled) off();
      else unsubscribe = off;
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // --- Files dropped onto the window. ---
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    void (async () => {
      const off = await subscribeToFileDrops((paths) => {
        void handleDropRef.current(paths);
      });
      if (cancelled) off();
      else unsubscribe = off;
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // --- Quitting: write the session one last time, so edits made in the last
  // moments before closing (inside the debounce) are not lost. ---
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    void (async () => {
      const off = await subscribeToQuit(() =>
        writeSession(buildSessionRecord(itemsRef.current, activeIdRef.current)),
      );
      if (cancelled) off();
      else unsubscribe = off;
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // --- Coming back to the window: compare the open buffers with disk. ---
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const off = await subscribeToAppFocus(() => {
        void checkAgainstDiskRef.current();
      });
      if (cancelled) off();
      else unsubscribe = off;
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isWorkspaceSearchShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        handleOpenWorkspaceSearchRef.current();
        return;
      }
      if (isReplaceShortcut(e, isMacPlatform)) {
        e.preventDefault();
        e.stopPropagation();
        handleOpenReplaceRef.current();
        return;
      }
      if (isDocumentSearchShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        handleOpenSearchRef.current();
        return;
      }
      // Ctrl+G on every platform: on macOS ⌘G is "find next" by convention.
      if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        e.stopPropagation();
        handleOpenGoToRef.current();
        return;
      }
      // Ctrl+Tab / Ctrl+PageDown and their reverses move between documents
      // (Ctrl on every platform, as browsers and editors do).
      if (e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === "Tab" || e.key === "PageDown" || e.key === "PageUp") {
          e.preventDefault();
          e.stopPropagation();
          const back = e.key === "PageUp" || (e.key === "Tab" && e.shiftKey);
          handleCycleRef.current(back ? -1 : 1);
          return;
        }
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && !e.altKey && e.code === "KeyS") {
        e.preventDefault();
        void handleSaveAsRef.current();
        return;
      }
      if (mod && e.altKey && !e.shiftKey && e.code === "KeyS") {
        e.preventDefault();
        void handleSaveAllRef.current();
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.code === "KeyT") {
        e.preventDefault();
        void handleReopenClosedRef.current();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        handleCloseActiveRef.current();
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.code === "KeyE") {
        e.preventDefault();
        e.stopPropagation();
        handleToggleFilesRef.current();
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        e.stopPropagation();
        handleToggleOutlineRef.current();
        return;
      }
      if (e.key === "F1" && !mod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        handleMenuCommandRef.current("shortcuts");
        return;
      }
      if (mod && !e.altKey) {
        // By physical key, so they work on every keyboard layout.
        const byCode: Partial<Record<string, MenuCommand>> = {
          Digit1: "view-editor",
          Digit2: "view-split",
          Digit3: "view-preview",
          Equal: "zoom-in",
          NumpadAdd: "zoom-in",
          Minus: "zoom-out",
          NumpadSubtract: "zoom-out",
          Digit0: "zoom-reset",
          Numpad0: "zoom-reset",
          Comma: "settings",
          KeyP: "print",
        };
        const command = byCode[e.code];
        // Shift is allowed only for zoom in (Mod+Shift+= is Mod++).
        if (command && (!e.shiftKey || command === "zoom-in")) {
          e.preventDefault();
          e.stopPropagation();
          handleMenuCommandRef.current(command);
          return;
        }
      }
      if (!mod || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        handleSaveRef.current();
      } else if (key === "n") {
        e.preventDefault();
        handleNewFileRef.current();
      } else if (key === "o") {
        e.preventDefault();
        void handleOpenFileRef.current();
      } else if (key === "\\") {
        e.preventDefault();
        handleToggleSidebarRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    function onEscape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      handleCloseSearchRef.current();
    }
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [searchOpen]);

  const pendingRemoveItem =
    items.find((t) => t.id === pendingRemove) ?? null;
  const pendingRemoveName = pendingRemoveItem?.name ?? "Untitled";
  const renameItem = items.find((t) => t.id === renameTarget) ?? null;
  const renameStemLength = renameItem
    ? renameItem.name.lastIndexOf(".") > 0
      ? renameItem.name.lastIndexOf(".")
      : renameItem.name.length
    : 0;
  const trashItem = items.find((t) => t.id === trashTarget) ?? null;

  const modKey = isMacPlatform ? "⌘" : "Ctrl";

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[color:var(--bg)] text-[color:var(--text)]">
      {!sidebarCollapsed && (
        <>
          <aside
            style={{ width: sidebarWidth }}
            className="shrink-0 h-full overflow-hidden bg-[color:var(--panel)]"
          >
            {sidebarView === "recents" ? (
              <RecentsPanel
                items={recentEntries}
                activeId={activeId}
                onActivate={(id) => void activateItem(id)}
                onRemove={handleRemove}
                onRemoveMany={handleRemoveMany}
                onRename={setRenameTarget}
                onTrash={setTrashTarget}
              />
            ) : sidebarView === "files" ? (
              <FileTreePanel
                key={workspaceRoot ?? ""}
                rootPath={workspaceRoot}
                activePath={activeItem?.path ?? null}
                onChooseFolder={() => void handleChooseWorkspaceRoot()}
                onOpenFile={(path) => void openPaths([path])}
                onClose={() => setSidebarView("recents")}
              />
            ) : sidebarView === "outline" ? (
              <OutlinePanel
                fileName={activeItem?.name ?? null}
                isMarkdown={activeIsMarkdown}
                headings={outlineHeadings}
                onSelect={handleOutlineSelect}
                onClose={() => setSidebarView("recents")}
              />
            ) : (
              <WorkspaceSearchPanel
                scope={workspaceSearchScope}
                rootPath={workspaceRoot}
                openFileCount={items.length}
                query={workspaceSearchQuery}
                files={workspaceSearchFiles}
                status={workspaceSearchStatus}
                error={workspaceSearchError}
                focusRequest={workspaceSearchFocusRequest}
                onScopeChange={handleWorkspaceSearchScopeChange}
                onChooseFolder={() => void handleChooseWorkspaceRoot()}
                onQueryChange={handleWorkspaceSearchQueryChange}
                onSearch={() => void handleRunWorkspaceSearch()}
                onSelectResult={(file, lineNumber) =>
                  void handleWorkspaceSearchResult(file, lineNumber)
                }
                onClose={handleCloseWorkspaceSearch}
                options={workspaceSearchOptions}
                onOptionsChange={setWorkspaceSearchOptions}
                replaceText={workspaceReplaceText}
                onReplaceTextChange={setWorkspaceReplaceText}
                onReplaceAll={() => void handleWorkspaceReplaceAll()}
              />
            )}
          </aside>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            onPointerDown={startResize}
            style={{ touchAction: "none" }}
            className="relative w-px shrink-0 cursor-col-resize bg-[color:var(--border)] transition-colors hover:bg-[color:var(--accent)] before:absolute before:inset-y-0 before:-left-1 before:-right-1 before:content-['']"
          />
        </>
      )}
      <div className="flex-1 min-w-0 h-full flex flex-col">
        <Toolbar
          viewMode={viewMode}
          viewModesEnabled={!isDataLanguage(activeLanguage)}
          theme={theme}
          saveEnabled={saveEnabled}
          saving={activeSaving}
          autoSave={autoSave}
          sidebarCollapsed={sidebarCollapsed}
          searchEnabled={activeItem !== null}
          workspaceSearchOpen={workspaceSearchOpen}
          outlineOpen={outlineOpen}
          filesOpen={filesOpen}
          onToggleFiles={handleToggleFiles}
          modKey={modKey}
          onToggleSidebar={handleToggleSidebar}
          onNewFile={handleNewFile}
          onOpenFile={handleOpenFile}
          onSave={handleSave}
          onFind={handleOpenSearch}
          onSearchFiles={handleOpenWorkspaceSearch}
          onToggleOutline={handleToggleOutline}
          onToggleAutoSave={handleToggleAutoSave}
          onSetViewMode={handleSetViewMode}
          onToggleTheme={handleToggleTheme}
          updates={
            <UpdatePopover
              currentVersion={appVersion}
              state={updates.state}
              canInstall={updates.canInstall}
              autoCheck={updates.autoCheck}
              onSetAutoCheck={updates.setAutoCheck}
              onCheckNow={updates.checkNow}
              onDownload={updates.download}
              onCancelDownload={updates.cancelDownload}
              onInstall={updates.install}
              onRetry={updates.retry}
              onOpenRelease={openReleasePage}
            />
          }
        />
        {error !== null && (
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        )}
        {activeItem !== null && activeItem.external !== null && (
          <ExternalChangeBanner
            name={activeItem.name}
            kind={activeItem.external.kind}
            unsaved={hasUnsavedWork(activeItem)}
            onReload={() => void reloadItemFromDisk(activeItem.id)}
            onDismiss={() => acknowledgeExternalChange(activeItem.id)}
          />
        )}
        <div className="flex-1 min-h-0">
          {activeItem === null ? (
            <EmptyState modKey={modKey} />
          ) : (
            <Workspace
              text={activeText}
              documentPath={activeItem.path}
              onOpenDocument={(path) => void openLinkedDocument(path)}
              language={activeLanguage}
              viewMode={viewMode}
              theme={theme}
              onTextChange={updateActiveItemText}
              onFormat={(id) => editorRef.current?.format(id)}
              onDataAction={(id) => editorRef.current?.runDataAction(id)}
              onDataActionResult={setError}
              onLanguageChange={handleSetLanguage}
              modKey={modKey}
              searchOpen={searchOpen}
              searchFocusRequest={searchFocusRequest}
              searchQuery={searchQuery}
              searchStatus={searchStatus}
              onSearchQueryChange={handleSearchQueryChange}
              onFindNext={handleFindNext}
              onFindPrevious={handleFindPrevious}
              onSearchResultChange={setSearchStatus}
              onCloseSearch={handleCloseSearch}
              searchOptions={searchOptions}
              onSearchOptionsChange={handleSearchOptionsChange}
              replaceOpen={replaceOpen}
              onReplaceOpenChange={setReplaceOpen}
              replaceText={replaceText}
              onReplaceTextChange={setReplaceText}
              onReplace={handleReplace}
              onReplaceAll={handleReplaceAll}
              replaceFocusRequest={replaceFocusRequest}
              format={activeItem.format}
              onFormatChange={handleSetFormat}
              goToOpen={goToOpen}
              goToFocusRequest={goToFocusRequest}
              onOpenGoTo={handleOpenGoTo}
              onCloseGoTo={() => setGoToOpen(false)}
              spellcheck={spellcheck}
              fontSize={editorFontSize}
              onPasteImage={handlePasteImage}
              allowRemoteImages={remoteImages}
              editorRef={editorRef}
              previewRef={previewRef}
            />
          )}
        </div>
      </div>
      <ConfirmDialog
        open={pendingRemove !== null}
        title={`Save changes to ${pendingRemoveName}?`}
        message="You have unsaved changes. Save them now, discard them, or cancel and keep the item in the list?"
        onSave={() => {
          void handleConfirmSave();
        }}
        onDiscard={handleConfirmDiscard}
        onCancel={handleConfirmCancel}
      />
      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onChange={handleSettingChange}
        onClose={() => setSettingsOpen(false)}
      />
      <ShortcutsDialog
        open={shortcutsOpen}
        isMac={isMacPlatform}
        onClose={() => setShortcutsOpen(false)}
      />
      <PromptDialog
        open={renameTarget !== null}
        title="Rename"
        initialValue={renameItem?.name ?? ""}
        selectUpTo={renameStemLength}
        confirmLabel="Rename"
        onConfirm={(value) => void handleRenameConfirm(value)}
        onCancel={() => setRenameTarget(null)}
      />
      <PromptDialog
        open={trashTarget !== null}
        title={`Move ${trashItem?.name ?? "this file"} to the trash?`}
        message={
          trashItem && hasUnsavedWork(trashItem)
            ? "Its unsaved changes will be lost. You can restore the file itself from the trash."
            : "You can restore it from the trash."
        }
        confirmLabel="Move to trash"
        destructive
        onConfirm={() => void handleTrashConfirm()}
        onCancel={() => setTrashTarget(null)}
      />
      <UpdateDialog
        version={updates.offeredVersion}
        canInstall={updates.canInstall}
        onUpdate={() => {
          if (updates.canInstall) {
            updates.download();
          } else {
            openReleasePage(updates.offeredVersion);
            updates.later();
          }
        }}
        onLater={updates.later}
        onSkip={updates.skip}
        onWhatsNew={() => openReleasePage(updates.offeredVersion)}
      />
    </div>
  );
}

export default App;
