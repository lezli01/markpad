// Single chokepoint for Tauri's dialog, file read/write, and window APIs.
// No other module in the app should import @tauri-apps/plugin-dialog or
// @tauri-apps/api/webviewWindow, or invoke the text-file commands — grep for
// those names to verify.
//
// Companion chokepoints (added in Feature 007):
//   - src/lib/session.ts        owns load_session / save_session
//   - src/lib/launchFiles.ts    owns get_pending_files + markpad://open-files event
//
// statTextFile and subscribeToAppFocus are the two primitives external-change
// detection needs; the policy that uses them lives in src/lib/externalChange.ts.
//
// Every read and write goes through the Rust `read_text_file_by_path` /
// `write_text_file_by_path` commands rather than the fs plugin: programmatic
// paths (CLI args, OS file activations, session restore) don't get the fs
// plugin's implicit per-dialog scope grant, and the Rust side is where a file's
// encoding and byte-order mark are decoded and written back (text_file.rs).

import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { DocumentLanguage } from "./documentLanguage";
import {
  applyLineEnding,
  asEncoding,
  detectLineEnding,
  normalizeLineEndings,
  type Encoding,
  type TextFormat,
} from "./textFormat";

const MARKDOWN_FILTER = { name: "Markdown", extensions: ["md", "markdown"] };
const JSON_FILTER = { name: "JSON", extensions: ["json"] };
const YAML_FILTER = { name: "YAML", extensions: ["yaml", "yml"] };
const XML_FILTER = {
  name: "XML",
  extensions: ["xml", "xsd", "xsl", "xslt", "svg", "plist"],
};
const ALL_FILES_FILTER = { name: "All Files", extensions: ["*"] };

// Save-As leads with the document's own language so the dialog defaults to the
// right extension for an untitled draft; the others stay available behind it.
const SAVE_FILTERS: Record<
  DocumentLanguage,
  ReadonlyArray<{ name: string; extensions: string[] }>
> = {
  markdown: [
    MARKDOWN_FILTER,
    JSON_FILTER,
    YAML_FILTER,
    XML_FILTER,
    ALL_FILES_FILTER,
  ],
  json: [
    JSON_FILTER,
    MARKDOWN_FILTER,
    YAML_FILTER,
    XML_FILTER,
    ALL_FILES_FILTER,
  ],
  yaml: [
    YAML_FILTER,
    MARKDOWN_FILTER,
    JSON_FILTER,
    XML_FILTER,
    ALL_FILES_FILTER,
  ],
  xml: [
    XML_FILTER,
    MARKDOWN_FILTER,
    JSON_FILTER,
    YAML_FILTER,
    ALL_FILES_FILTER,
  ],
};

export type OpenResult =
  | {
      kind: "ok";
      name: string;
      path: string;
      /** The text as the editor holds it: `\n` line endings, no BOM. */
      content: string;
      /** How to write it back so the file's bytes are preserved. */
      format: TextFormat;
    }
  | { kind: "cancelled" }
  | { kind: "error"; message: string };

/** Cheap change stamp for a file on disk; see FileStamp in launch_files.rs. */
export type DiskStamp = { mtimeMs: number | null; size: number };

export type StatResult =
  | { kind: "ok"; stamp: DiskStamp }
  | { kind: "missing" }
  | { kind: "error"; message: string };

export type SaveResult = { kind: "ok" } | { kind: "error"; message: string };

export type SaveAsResult =
  | { kind: "ok"; name: string; path: string }
  | { kind: "cancelled" }
  | { kind: "error"; message: string };

export type OpenFolderResult =
  | { kind: "ok"; path: string }
  | { kind: "cancelled" }
  | { kind: "error"; message: string };

function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

type DecodedText = { content: string; encoding: string; bom: boolean };

/**
 * Turn what the Rust side decoded into the editor's representation (`\n` line
 * endings) plus the format needed to write it back unchanged. Without the
 * normalization a CRLF file would show as "modified" the moment it loaded, as
 * CodeMirror reports `\n`-only text.
 */
function fromDecoded(decoded: DecodedText): { content: string; format: TextFormat } {
  return {
    content: normalizeLineEndings(decoded.content),
    format: {
      encoding: asEncoding(decoded.encoding) ?? "utf-8",
      bom: decoded.bom,
      eol: detectLineEnding(decoded.content),
    },
  };
}

async function readDecoded(path: string): Promise<OpenResult> {
  const decoded = await invoke<DecodedText>("read_text_file_by_path", { path });
  return { kind: "ok", name: basename(path), path, ...fromDecoded(decoded) };
}

async function writeEncoded(path: string, text: string, format: TextFormat): Promise<void> {
  await invoke<void>("write_text_file_by_path", {
    path,
    content: applyLineEnding(text, format.eol),
    encoding: format.encoding satisfies Encoding,
    bom: format.bom,
  });
}

function friendlyMessage(err: unknown): string {
  const raw = typeof err === "string" ? err : err instanceof Error ? err.message : "";
  const lower = raw.toLowerCase();
  if (lower.includes("permission") || lower.includes("denied")) {
    return "Could not open this file: permission denied.";
  }
  if (
    lower.includes("not found") ||
    lower.includes("no such file") ||
    lower.includes("does not exist")
  ) {
    return "Could not open this file: it may have been moved or deleted.";
  }
  if (
    lower.includes("utf-8") ||
    lower.includes("invalid") ||
    lower.includes("stream did not contain") ||
    lower.includes("not a text")
  ) {
    return "Could not open this file: it does not appear to be a text file.";
  }
  // Messages written for the user on the Rust side (an encoding that cannot
  // hold a character) are passed through as they are.
  if (raw.includes("encoding")) return raw;
  return "This file could not be accessed. It may be locked, read-only, or you may not have permission.";
}

export async function openTextFileByPath(path: string): Promise<OpenResult> {
  if (typeof path !== "string" || path.length === 0) {
    return { kind: "error", message: "Empty path." };
  }
  try {
    return await readDecoded(path);
  } catch (err) {
    console.warn("Failed to read file by path:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}

/**
 * Read a file and stamp it in one go, for the callers that want a baseline to
 * compare against later (see lib/externalChange.ts).
 *
 * The stamp is taken FIRST, on purpose: a write landing between the two calls
 * then leaves a stamp that looks older than the content it labels, which costs
 * one redundant read on the next check. Stamping afterwards would leave one that
 * looks current for content we never saw, hiding that change for good.
 *
 * `stamp` is null when only the stat failed — an unknown baseline is safe, it
 * just means the next check reads instead of trusting the stamp.
 */
export async function openTextFileByPathWithStamp(
  path: string,
): Promise<{ result: OpenResult; stamp: DiskStamp | null }> {
  const stat = await statTextFile(path);
  const result = await openTextFileByPath(path);
  return { result, stamp: stat.kind === "ok" ? stat.stamp : null };
}

/**
 * Stamp a file without reading it, so an open document can be checked against
 * disk cheaply. A path that no longer exists reports `missing` rather than an
 * error — see lib/externalChange.ts for what the caller does with each outcome.
 */
export async function statTextFile(path: string): Promise<StatResult> {
  try {
    const stamp = await invoke<DiskStamp | null>("stat_text_file_by_path", {
      path,
    });
    return stamp === null ? { kind: "missing" } : { kind: "ok", stamp };
  } catch (err) {
    console.warn("Failed to stat file:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}

export async function openTextFile(): Promise<OpenResult> {
  let picked: string | string[] | null;
  try {
    picked = await open({
      multiple: false,
      directory: false,
      filters: [
        MARKDOWN_FILTER,
        JSON_FILTER,
        YAML_FILTER,
        XML_FILTER,
        ALL_FILES_FILTER,
      ],
    });
  } catch (err) {
    console.warn("Open dialog failed:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }

  if (picked === null) {
    return { kind: "cancelled" };
  }

  const path = Array.isArray(picked) ? picked[0] : picked;
  if (typeof path !== "string" || path.length === 0) {
    return { kind: "cancelled" };
  }

  try {
    return await readDecoded(path);
  } catch (err) {
    console.warn("Failed to read file:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}

/** Pick the explicit root used by workspace-wide content search. Keeping the
 * dialog here preserves fileOpen.ts as the app's single dialog/fs chokepoint. */
export async function openWorkspaceFolder(): Promise<OpenFolderResult> {
  let picked: string | string[] | null;
  try {
    picked = await open({ multiple: false, directory: true });
  } catch (error) {
    console.warn("Open folder dialog failed:", error);
    return {
      kind: "error",
      message: "Could not open the folder picker. Please try again.",
    };
  }

  if (picked === null) {
    return { kind: "cancelled" };
  }
  const path = Array.isArray(picked) ? picked[0] : picked;
  return typeof path === "string" && path.length > 0
    ? { kind: "ok", path }
    : { kind: "cancelled" };
}

export async function saveTextFile(
  path: string,
  content: string,
  format: TextFormat,
): Promise<SaveResult> {
  try {
    await writeEncoded(path, content, format);
    return { kind: "ok" };
  } catch (err) {
    console.warn("Failed to save file:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}

export async function saveTextFileAs(
  content: string,
  format: TextFormat,
  defaultName?: string,
  language: DocumentLanguage = "markdown",
): Promise<SaveAsResult> {
  let picked: string | null;
  try {
    picked = await save({
      filters: [...SAVE_FILTERS[language]],
      defaultPath: defaultName,
    });
  } catch (err) {
    console.warn("Save dialog failed:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }

  if (picked === null) {
    return { kind: "cancelled" };
  }

  try {
    await writeEncoded(picked, content, format);
    return { kind: "ok", name: basename(picked), path: picked };
  } catch (err) {
    console.warn("Failed to save file:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}

/**
 * Fire `handler` whenever the user comes back to markpad from somewhere else.
 * This is the trigger for the external-change sweep (see lib/externalChange.ts):
 * the window regaining focus is the moment the file they just edited elsewhere
 * could have changed.
 *
 * Two sources, because neither alone is dependable across platforms: Tauri's own
 * `tauri://focus`, which reports OS window focus, and the webview's DOM `focus`,
 * which covers a webview that takes focus without the window event firing.
 * Duplicate fires are expected and harmless — the sweep coalesces them.
 */
export async function subscribeToAppFocus(
  handler: () => void,
): Promise<() => void> {
  const onDomFocus = () => handler();
  window.addEventListener("focus", onDomFocus);

  let unlistenTauri: (() => void) | null = null;
  try {
    unlistenTauri = await getCurrentWebviewWindow().onFocusChanged(
      ({ payload: focused }) => {
        if (focused) handler();
      },
    );
  } catch (err) {
    console.warn("Failed to subscribe to window focus:", err);
  }

  return () => {
    window.removeEventListener("focus", onDomFocus);
    unlistenTauri?.();
  };
}

export async function setWindowTitle(fileName: string | null): Promise<void> {
  try {
    const win = getCurrentWebviewWindow();
    await win.setTitle(fileName ? `${fileName} — MarkPad` : "MarkPad");
  } catch (err) {
    console.warn("Failed to set window title:", err);
  }
}

/**
 * Ask where to save a copy of a document, without writing anything. Used by
 * Save As for documents that already have a path, so the caller can check the
 * choice (another open document may already own it) before writing.
 */
export async function pickSavePath(
  defaultPath: string,
  language: DocumentLanguage,
): Promise<OpenFolderResult> {
  try {
    const picked = await save({
      filters: [...SAVE_FILTERS[language]],
      defaultPath,
    });
    return picked === null ? { kind: "cancelled" } : { kind: "ok", path: picked };
  } catch (err) {
    console.warn("Save dialog failed:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}

export async function renamePath(from: string, to: string): Promise<SaveResult> {
  try {
    await invoke<void>("rename_path", { from, to });
    return { kind: "ok" };
  } catch (err) {
    console.warn("Failed to rename:", err);
    const raw = typeof err === "string" ? err : "";
    return {
      kind: "error",
      message: raw.includes("already exists") ? raw : friendlyMessage(err),
    };
  }
}

export async function trashPath(path: string): Promise<SaveResult> {
  try {
    await invoke<void>("trash_path", { path });
    return { kind: "ok" };
  } catch (err) {
    console.warn("Failed to move to trash:", err);
    return {
      kind: "error",
      message: `Could not move ${basename(path)} to the trash.`,
    };
  }
}

const PASTE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
};

/** Whether a pasted file is an image the app can store. */
export function isPastableImage(type: string): boolean {
  return type in PASTE_EXTENSIONS;
}

/**
 * Store a pasted image in an `assets` folder beside `documentPath`; resolves
 * to the link path relative to the document.
 */
export async function savePastedImage(
  documentPath: string,
  image: Blob,
): Promise<{ kind: "ok"; path: string } | { kind: "error"; message: string }> {
  const ext = PASTE_EXTENSIONS[image.type];
  if (!ext) return { kind: "error", message: "This kind of image cannot be pasted." };
  try {
    const bytes = new Uint8Array(await image.arrayBuffer());
    const path = await invoke<string>("save_pasted_image", bytes, {
      headers: {
        "x-document-path": encodeURIComponent(documentPath),
        "x-image-extension": ext,
      },
    });
    return { kind: "ok", path };
  } catch (err) {
    console.warn("Failed to save pasted image:", err);
    return { kind: "error", message: "Could not save the pasted image next to the document." };
  }
}

/**
 * Fire `handler` with the paths of files dropped onto the window. The webview
 * never sees the drop itself (navigation.rs would block it anyway); Tauri
 * reports it as an event with real file system paths.
 */
export async function subscribeToFileDrops(
  handler: (paths: string[]) => void,
): Promise<() => void> {
  try {
    return await getCurrentWebviewWindow().onDragDropEvent((event) => {
      if (event.payload.type === "drop" && event.payload.paths.length > 0) {
        handler(event.payload.paths);
      }
    });
  } catch (err) {
    console.warn("Failed to subscribe to file drops:", err);
    return () => {};
  }
}

/** Where to write an exported HTML page. */
export async function pickExportPath(defaultPath: string): Promise<OpenFolderResult> {
  try {
    const picked = await save({
      filters: [{ name: "Web page", extensions: ["html", "htm"] }],
      defaultPath,
    });
    return picked === null ? { kind: "cancelled" } : { kind: "ok", path: picked };
  } catch (err) {
    console.warn("Save dialog failed:", err);
    return { kind: "error", message: friendlyMessage(err) };
  }
}
