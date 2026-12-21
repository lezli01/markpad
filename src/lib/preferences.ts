// Single chokepoint for user preferences. The rest of the app MUST NOT touch
// localStorage directly; future contributors can grep for "localStorage" to
// verify this invariant (per contracts/components.md and Principle VIII).

export type Theme = "light" | "dark";
export type ViewMode = "editor" | "preview" | "split";

const THEME_KEY = "markpad.theme";
const VIEW_MODE_KEY = "markpad.viewMode";
const AUTO_SAVE_KEY = "markpad.autoSave";
const SIDEBAR_WIDTH_KEY = "markpad.sidebarWidth";
const SIDEBAR_COLLAPSED_KEY = "markpad.sidebarCollapsed";
const UPDATE_CHECK_KEY = "markpad.updateCheck";
const SKIPPED_UPDATE_KEY = "markpad.skippedUpdate";
const REMOTE_IMAGES_KEY = "markpad.remoteImages";
const SPELLCHECK_KEY = "markpad.spellcheck";
const FONT_SIZE_KEY = "markpad.editorFontSize";
const WORKSPACE_ROOT_KEY = "markpad.workspaceRoot";

// The recents sidebar can be dragged between these bounds; the default sits
// comfortably for typical filenames without crowding the editor.
export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_MAX_WIDTH = 520;
export const SIDEBAR_DEFAULT_WIDTH = 260;

function clampSidebarWidth(px: number): number {
  if (!Number.isFinite(px)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(px)));
}

const ALLOWED_THEMES: readonly Theme[] = ["light", "dark"];
const ALLOWED_VIEW_MODES: readonly ViewMode[] = ["editor", "preview", "split"];
const ALLOWED_AUTO_SAVE = ["on", "off"] as const;

export function resolveSystemTheme(): Theme {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
  } catch {
    // fall through
  }
  return "light";
}

export function getTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored !== null && (ALLOWED_THEMES as readonly string[]).includes(stored)) {
      return stored as Theme;
    }
  } catch {
    // localStorage unavailable — fall through to system default
  }
  return resolveSystemTheme();
}

export function setTheme(theme: Theme): void {
  if (!(ALLOWED_THEMES as readonly string[]).includes(theme)) {
    throw new TypeError(`Invalid theme: ${String(theme)}`);
  }
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch (err) {
    console.warn("Failed to persist theme preference:", err);
  }
}

export function getViewMode(): ViewMode {
  try {
    const stored = window.localStorage.getItem(VIEW_MODE_KEY);
    if (
      stored !== null &&
      (ALLOWED_VIEW_MODES as readonly string[]).includes(stored)
    ) {
      return stored as ViewMode;
    }
  } catch {
    // fall through to default
  }
  return "split";
}

export function setViewMode(mode: ViewMode): void {
  if (!(ALLOWED_VIEW_MODES as readonly string[]).includes(mode)) {
    throw new TypeError(`Invalid view mode: ${String(mode)}`);
  }
  try {
    window.localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch (err) {
    console.warn("Failed to persist view mode preference:", err);
  }
}

export function getAutoSave(): boolean {
  try {
    const stored = window.localStorage.getItem(AUTO_SAVE_KEY);
    if (
      stored !== null &&
      (ALLOWED_AUTO_SAVE as readonly string[]).includes(stored)
    ) {
      return stored === "on";
    }
  } catch {
    // fall through to default
  }
  return false;
}

export function setAutoSave(on: boolean): void {
  try {
    window.localStorage.setItem(AUTO_SAVE_KEY, on ? "on" : "off");
  } catch (err) {
    console.warn("Failed to persist auto-save preference:", err);
  }
}

export function getSidebarWidth(): number {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
    if (stored !== null) {
      const parsed = Number.parseInt(stored, 10);
      if (!Number.isNaN(parsed)) {
        return clampSidebarWidth(parsed);
      }
    }
  } catch {
    // fall through to default
  }
  return SIDEBAR_DEFAULT_WIDTH;
}

export function setSidebarWidth(px: number): void {
  try {
    window.localStorage.setItem(
      SIDEBAR_WIDTH_KEY,
      String(clampSidebarWidth(px)),
    );
  } catch (err) {
    console.warn("Failed to persist sidebar width preference:", err);
  }
}

export function getSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "on";
  } catch {
    return false;
  }
}

export function setSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(
      SIDEBAR_COLLAPSED_KEY,
      collapsed ? "on" : "off",
    );
  } catch (err) {
    console.warn("Failed to persist sidebar collapsed preference:", err);
  }
}

/** Whether MarkPad looks for new versions on its own. On unless turned off. */
export function getUpdateCheck(): boolean {
  try {
    return window.localStorage.getItem(UPDATE_CHECK_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setUpdateCheck(on: boolean): void {
  try {
    window.localStorage.setItem(UPDATE_CHECK_KEY, on ? "on" : "off");
  } catch (err) {
    console.warn("Failed to persist update check preference:", err);
  }
}

/** The version the user chose to skip, if any. */
export function getSkippedUpdate(): string | null {
  try {
    return window.localStorage.getItem(SKIPPED_UPDATE_KEY);
  } catch {
    return null;
  }
}

export function setSkippedUpdate(version: string): void {
  try {
    window.localStorage.setItem(SKIPPED_UPDATE_KEY, version);
  } catch (err) {
    console.warn("Failed to persist skipped update preference:", err);
  }
}

/** Whether the preview fetches images from the web. On unless turned off. */
export function getRemoteImages(): boolean {
  try {
    return window.localStorage.getItem(REMOTE_IMAGES_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setRemoteImages(on: boolean): void {
  try {
    window.localStorage.setItem(REMOTE_IMAGES_KEY, on ? "on" : "off");
  } catch (err) {
    console.warn("Failed to persist remote images preference:", err);
  }
}

/** Spell checking of Markdown prose in the editor. On unless turned off. */
export function getSpellcheck(): boolean {
  try {
    return window.localStorage.getItem(SPELLCHECK_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSpellcheck(on: boolean): void {
  try {
    window.localStorage.setItem(SPELLCHECK_KEY, on ? "on" : "off");
  } catch (err) {
    console.warn("Failed to persist spell check preference:", err);
  }
}

export const FONT_SIZE_MIN = 10;
export const FONT_SIZE_MAX = 28;
export const FONT_SIZE_DEFAULT = 14;

export function clampFontSize(px: number): number {
  if (!Number.isFinite(px)) return FONT_SIZE_DEFAULT;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(px)));
}

/** Editor text size in px. */
export function getEditorFontSize(): number {
  try {
    const stored = window.localStorage.getItem(FONT_SIZE_KEY);
    if (stored !== null) return clampFontSize(Number.parseInt(stored, 10));
  } catch {
    // fall through to default
  }
  return FONT_SIZE_DEFAULT;
}

export function setEditorFontSize(px: number): void {
  try {
    window.localStorage.setItem(FONT_SIZE_KEY, String(clampFontSize(px)));
  } catch (err) {
    console.warn("Failed to persist editor font size preference:", err);
  }
}

/** The folder shown in the file tree and searched by folder search. */
export function getWorkspaceRoot(): string | null {
  try {
    const stored = window.localStorage.getItem(WORKSPACE_ROOT_KEY);
    return stored !== null && stored !== "" ? stored : null;
  } catch {
    return null;
  }
}

export function setWorkspaceRoot(path: string | null): void {
  try {
    if (path === null) window.localStorage.removeItem(WORKSPACE_ROOT_KEY);
    else window.localStorage.setItem(WORKSPACE_ROOT_KEY, path);
  } catch (err) {
    console.warn("Failed to persist workspace folder:", err);
  }
}

/** The theme setting: a fixed theme, or follow the system's. */
export type ThemeChoice = Theme | "system";

export function getThemeChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // fall through
  }
  return "system";
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === "system") window.localStorage.removeItem(THEME_KEY);
    else setTheme(choice);
  } catch (err) {
    console.warn("Failed to persist theme preference:", err);
  }
}

const ZOOM_KEY = "markpad.zoom";
/** Zoom steps for the whole window, as in a browser. */
export const ZOOM_LEVELS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

export function getZoom(): number {
  try {
    const stored = Number(window.localStorage.getItem(ZOOM_KEY));
    if ((ZOOM_LEVELS as readonly number[]).includes(stored)) return stored;
  } catch {
    // fall through
  }
  return 1;
}

export function setZoom(level: number): void {
  try {
    window.localStorage.setItem(ZOOM_KEY, String(level));
  } catch (err) {
    console.warn("Failed to persist zoom:", err);
  }
}

/** The next zoom step in `direction`, staying at the ends. */
export function stepZoom(current: number, direction: 1 | -1): number {
  const levels = ZOOM_LEVELS as readonly number[];
  const index = levels.indexOf(current);
  if (index === -1) return 1;
  return levels[Math.min(levels.length - 1, Math.max(0, index + direction))];
}

const SPLIT_KEY = "markpad.splitRatio";
export const SPLIT_MIN = 0.2;
export const SPLIT_MAX = 0.8;

/** The editor's share of the width in split view. */
export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, ratio));
}

export function getSplitRatio(): number {
  try {
    const stored = window.localStorage.getItem(SPLIT_KEY);
    if (stored !== null) return clampSplitRatio(Number(stored));
  } catch {
    // fall through
  }
  return 0.5;
}

export function setSplitRatio(ratio: number): void {
  try {
    window.localStorage.setItem(SPLIT_KEY, String(clampSplitRatio(ratio)));
  } catch (err) {
    console.warn("Failed to persist split ratio:", err);
  }
}
