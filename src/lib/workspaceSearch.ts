import { invoke } from "@tauri-apps/api/core";
import type { SearchOptions } from "./documentSearch";

/** Match options plus, for a folder, comma-separated globs (`*.md, docs/**`)
    the file's path inside the folder must or must not match. */
export type WorkspaceSearchOptions = SearchOptions & {
  include: string;
  exclude: string;
};

export const DEFAULT_WORKSPACE_SEARCH_OPTIONS: WorkspaceSearchOptions = {
  matchCase: false,
  wholeWord: false,
  regexp: false,
  include: "",
  exclude: "",
};

function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

/**
 * The pattern a query stands for under `options`, global so it can drive a
 * replacement; null when a regular expression does not compile. Whole words
 * are bounded by any non-letter, non-digit character, as in the editor.
 */
export function searchPattern(query: string, options: SearchOptions): RegExp | null {
  let source = options.regexp ? query : escapeRegExp(query);
  if (options.wholeWord) {
    source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  }
  try {
    return new RegExp(source, options.matchCase ? "gu" : "giu");
  } catch {
    return null;
  }
}

/**
 * Apply a replace-all to a document's text, as the find bar would. With a
 * regular expression, `$1`… and `$&` in the replacement refer to the match.
 */
export function replaceInText(
  text: string,
  query: string,
  options: SearchOptions,
  replacement: string,
): { text: string; count: number } {
  const pattern = searchPattern(query, options);
  if (pattern === null || query === "") return { text, count: 0 };
  let count = 0;
  const next = text.replace(pattern, (...args) => {
    const match = args[0] as string;
    if (match === "") return match;
    count++;
    if (!options.regexp) return replacement;
    // (match, ...groups, offset, input[, namedGroups])
    const end = typeof args[args.length - 1] === "object" ? -3 : -2;
    const groups = args.slice(1, end) as (string | undefined)[];
    return replacement.replace(/\$(\$|&|\d{1,2})/g, (_token, ref: string) => {
      if (ref === "$") return "$";
      if (ref === "&") return match;
      return groups[Number(ref) - 1] ?? "";
    });
  });
  return { text: next, count };
}

export type WorkspaceSearchMatch = {
  lineNumber: number;
  preview: string;
};

export type WorkspaceSearchScope = "openFiles" | "folder";

export const DEFAULT_WORKSPACE_SEARCH_SCOPE: WorkspaceSearchScope =
  "openFiles";

export type OpenFileSearchSource = {
  itemId: string;
  name: string;
  path: string | null;
  content: string;
};

export type WorkspaceSearchFile = {
  itemId?: string;
  name: string;
  path: string | null;
  relativePath: string;
  matches: WorkspaceSearchMatch[];
};

export type WorkspaceSearchResult =
  | { kind: "ok"; files: WorkspaceSearchFile[] }
  | { kind: "error"; message: string };

export type WorkspaceSearchStatus = "idle" | "searching" | "complete";

export function isWorkspaceSearchShortcut(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === "f"
  );
}

export function countWorkspaceSearchMatches(
  files: WorkspaceSearchFile[],
): number {
  return files.reduce((total, file) => total + file.matches.length, 0);
}

const PREVIEW_LIMIT = 160;

function shortenPreview(line: string): string {
  const characters = Array.from(line.trim());
  const preview = characters.slice(0, PREVIEW_LIMIT).join("");
  return characters.length > PREVIEW_LIMIT ? `${preview}…` : preview;
}

/** Search the live buffers for files currently open in MarkPad. */
export function searchOpenFiles(
  sources: OpenFileSearchSource[],
  query: string,
  options: SearchOptions = DEFAULT_WORKSPACE_SEARCH_OPTIONS,
): WorkspaceSearchFile[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) return [];
  const pattern = searchPattern(trimmed, options);
  if (pattern === null) return [];
  const matchesLine = (line: string) => {
    pattern.lastIndex = 0;
    for (const match of line.matchAll(pattern)) {
      if (match[0] !== "") return true;
    }
    return false;
  };

  const results: WorkspaceSearchFile[] = [];
  for (const source of sources) {
    const matches: WorkspaceSearchMatch[] = [];
    for (const [index, line] of source.content.split(/\r\n?|\n/).entries()) {
      if (!matchesLine(line)) continue;
      matches.push({
        lineNumber: index + 1,
        preview: shortenPreview(line),
      });
    }
    if (matches.length === 0) continue;

    results.push({
      itemId: source.itemId,
      name: source.name,
      path: source.path,
      relativePath: source.path ?? "Unsaved draft",
      matches,
    });
  }
  return results;
}

export async function searchWorkspace(
  rootPath: string,
  query: string,
  options: WorkspaceSearchOptions = DEFAULT_WORKSPACE_SEARCH_OPTIONS,
): Promise<WorkspaceSearchResult> {
  try {
    const files = await invoke<WorkspaceSearchFile[]>("search_workspace", {
      rootPath,
      query,
      options,
    });
    return { kind: "ok", files };
  } catch (error) {
    console.warn("Workspace search failed:", error);
    if (typeof error === "string" && error.includes("regular expression")) {
      return { kind: "error", message: error };
    }
    return {
      kind: "error",
      message:
        "Could not search this folder. It may have moved, or some files may not be accessible.",
    };
  }
}

export type DirectoryEntry = { name: string; path: string; isDir: boolean };

/** One level of the file tree (see list_directory in workspace_search.rs). */
export async function listDirectory(
  path: string,
): Promise<{ kind: "ok"; entries: DirectoryEntry[] } | { kind: "error"; message: string }> {
  try {
    return { kind: "ok", entries: await invoke<DirectoryEntry[]>("list_directory", { path }) };
  } catch (error) {
    console.warn("Listing a folder failed:", error);
    return { kind: "error", message: "This folder could not be read." };
  }
}
