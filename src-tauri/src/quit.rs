use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter};

// Quitting waits for the frontend to write the session one last time.
//
// The session (recents list plus unsaved drafts) is saved a moment after each
// change, so closing the window or pressing Cmd+Q right after typing could lose
// the last edits. Both are intercepted here: the frontend is asked to flush, and
// calls `quit_app` once it has. A frontend that never answers cannot keep the
// app open — the exit goes ahead after a grace period regardless.
//
// Only exits the user started are held. Programmatic ones (`quit_app` itself,
// and the restart after an update, which flushes on its own) pass straight
// through, as Tauri gives them an exit code.

static QUITTING: AtomicBool = AtomicBool::new(false);
const GRACE: Duration = Duration::from_secs(3);

/// Ask the frontend to flush, at most once, and arm the fallback exit.
pub fn request_quit(app: &AppHandle) {
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    if app.emit("markpad://quit-requested", ()).is_err() {
        app.exit(0);
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(GRACE);
        app.exit(0);
    });
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}
