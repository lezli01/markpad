// Single chokepoint for session persistence (load/save the recents list + active state).
// The on-disk session.json is owned by the Rust side (src-tauri/src/session.rs); this module
// is the only TS importer of `invoke("load_session" | "save_session")`. The schema mirrors
// the Rust SessionRecord struct exactly (snake_case fields, version=2).
//
// Schema v2 (recents redesign): items replace tabs. A clean file item stores only its path;
// modified and untitled items also carry their unsaved buffer contents (text/saved_text) so
// drafts survive a restart. The Rust side migrates legacy v1 records transparently, so this
// module always receives a v2 record.

import { invoke } from "@tauri-apps/api/core";

export type SessionItem = {
  kind: "file" | "untitled";
  /** Absolute path for file items; null for untitled drafts. */
  path: string | null;
  /** Display name (basename for files, "Untitled-N" for drafts). */
  name: string;
  /** Whether the item had unsaved changes when persisted. */
  dirty: boolean;
  /** Unsaved buffer text — present for retained (untitled/dirty) items, else null. */
  text: string | null;
  /** Disk baseline text captured alongside `text` for accurate dirty tracking. */
  saved_text: string | null;
  /** Manual language override ("markdown" | "json" | "yaml" | "xml"); null when the
      language derives from the path. Absent in records written before JSON
      support — the Rust side defaults it to null. */
  language: string | null;
  /** Encoding, BOM and line endings of a retained buffer, and of its saved
      baseline; null for clean files, which are re-read from disk. Validated on
      load (asTextFormat), so the Rust side treats them as opaque. */
  format?: unknown;
  saved_format?: unknown;
};

export type SessionRecord = {
  version: 2;
  items: SessionItem[];
  active_index: number | null;
};

function emptySession(): SessionRecord {
  return { version: 2, items: [], active_index: null };
}

export async function loadSession(): Promise<SessionRecord> {
  try {
    const record = await invoke<SessionRecord>("load_session");
    if (record && record.version === 2 && Array.isArray(record.items)) {
      return record;
    }
    return emptySession();
  } catch (err) {
    console.warn("load_session failed; treating as empty session:", err);
    return emptySession();
  }
}

let lastWrite: Promise<void> = Promise.resolve();

/**
 * Writes the session and rejects if that fails. Writes run one at a time: they
 * share a temp file on the Rust side, and the newest record has to land last.
 */
export function writeSession(record: SessionRecord): Promise<void> {
  const write = lastWrite.then(() => invoke<void>("save_session", { record }));
  lastWrite = write.catch(() => {});
  return write;
}

export async function saveSession(record: SessionRecord): Promise<void> {
  try {
    await writeSession(record);
  } catch (err) {
    console.warn("save_session failed; session not persisted this round:", err);
  }
}
