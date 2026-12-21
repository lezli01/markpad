// The frontend half of quitting (see src-tauri/src/quit.rs): when the user closes
// the window or quits, Rust asks for one last flush before the app exits.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Longest a flush may hold up the exit; Rust has its own, longer, backstop. */
const FLUSH_LIMIT_MS = 2000;

export async function subscribeToQuit(
  flush: () => Promise<void>,
): Promise<() => void> {
  try {
    return await listen("markpad://quit-requested", () => {
      const limit = new Promise<void>((resolve) =>
        setTimeout(resolve, FLUSH_LIMIT_MS),
      );
      void Promise.race([flush().catch(() => {}), limit]).finally(() => {
        void invoke("quit_app");
      });
    });
  } catch (err) {
    console.warn("Failed to subscribe to quit requests:", err);
    return () => {};
  }
}
