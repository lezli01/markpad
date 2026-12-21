// Commands from the native menu (src-tauri/src/menu.rs), by id.

import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

export type MenuCommand =
  | "new"
  | "open"
  | "open-folder"
  | "reopen-closed"
  | "save"
  | "save-as"
  | "save-all"
  | "export-html"
  | "copy-html"
  | "print"
  | "close-file"
  | "settings"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "select-all"
  | "find"
  | "replace"
  | "find-in-files"
  | "go-to-line"
  | "view-editor"
  | "view-split"
  | "view-preview"
  | "toggle-files"
  | "toggle-outline"
  | "toggle-sidebar"
  | "zoom-in"
  | "zoom-out"
  | "zoom-reset"
  | "toggle-theme"
  | "shortcuts"
  | "check-updates"
  | "release-notes"
  | "report-issue";

/** Run `handler` for each menu command. Resolves to the unsubscribe call. */
export async function subscribeToMenu(
  handler: (command: MenuCommand) => void,
): Promise<() => void> {
  try {
    return await listen<string>("markpad://menu", (event) => {
      handler(event.payload as MenuCommand);
    });
  } catch {
    return () => {}; // outside Tauri (tests, plain browser)
  }
}

/** The native print dialog, which can also save a PDF. */
export async function printDocument(): Promise<void> {
  await invoke("print_document");
}
