use tauri::menu::{
    AboutMetadataBuilder, Menu, MenuItem, MenuItemBuilder, PredefinedMenuItem, Submenu,
    SubmenuBuilder,
};
use tauri::{AppHandle, Emitter, Wry};

// The application menu. Every custom item's id is a command name the frontend
// runs (see lib/menu.ts); the menu only forwards it.
//
// Keyboard shortcuts belong to the frontend, which handles them on every
// platform. The menu shows them, but only registers them as accelerators on
// macOS, where the web view sees a key first and an accelerator fires only
// when the page leaves the key alone — so nothing runs twice. On Windows and
// Linux an accelerator would compete with the page for the same key, so the
// shortcut is shown in the label instead (Windows right-aligns text after a
// tab; GTK shows the label as is, so it is left off there).

/// Command ids forwarded to the frontend.
pub const MENU_EVENT: &str = "markpad://menu";

fn item(
    app: &AppHandle,
    id: &str,
    label: &str,
    shortcut: Option<&str>,
) -> tauri::Result<MenuItem<Wry>> {
    let mut text = label.to_string();
    let mut builder_accel = None;
    if let Some(keys) = shortcut {
        if cfg!(target_os = "macos") {
            builder_accel = Some(keys);
        } else if cfg!(target_os = "windows") {
            text = format!("{label}\t{}", keys.replace("CmdOrCtrl", "Ctrl"));
        }
    }
    let mut builder = MenuItemBuilder::with_id(id, text);
    if let Some(keys) = builder_accel {
        builder = builder.accelerator(keys);
    }
    builder.build(app)
}

fn edit_menu(app: &AppHandle) -> tauri::Result<Submenu<Wry>> {
    let mut edit = SubmenuBuilder::new(app, "Edit");
    if cfg!(target_os = "macos") {
        // The system items are what make ⌘C, ⌘V … work in the web view at all.
        edit = edit
            .item(&PredefinedMenuItem::undo(app, None)?)
            .item(&PredefinedMenuItem::redo(app, None)?)
            .separator()
            .item(&PredefinedMenuItem::cut(app, None)?)
            .item(&PredefinedMenuItem::copy(app, None)?)
            .item(&PredefinedMenuItem::paste(app, None)?)
            .item(&PredefinedMenuItem::select_all(app, None)?);
    } else {
        // Run by the frontend against the editor, so they never fight the
        // web view's own handling of the same keys.
        edit = edit
            .item(&item(app, "undo", "Undo", Some("CmdOrCtrl+Z"))?)
            .item(&item(app, "redo", "Redo", Some("CmdOrCtrl+Y"))?)
            .separator()
            .item(&item(app, "cut", "Cut", Some("CmdOrCtrl+X"))?)
            .item(&item(app, "copy", "Copy", Some("CmdOrCtrl+C"))?)
            .item(&item(app, "paste", "Paste", Some("CmdOrCtrl+V"))?)
            .item(&item(app, "select-all", "Select All", Some("CmdOrCtrl+A"))?);
    }
    let replace_keys = if cfg!(target_os = "macos") {
        "Cmd+Alt+F"
    } else {
        "Ctrl+H"
    };
    edit.separator()
        .item(&item(app, "find", "Find…", Some("CmdOrCtrl+F"))?)
        .item(&item(app, "replace", "Replace…", Some(replace_keys))?)
        .item(&item(
            app,
            "find-in-files",
            "Find in Files…",
            Some("CmdOrCtrl+Shift+F"),
        )?)
        .item(&item(app, "go-to-line", "Go to Line…", Some("Ctrl+G"))?)
        .build()
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let mut file = SubmenuBuilder::new(app, "File")
        .item(&item(app, "new", "New", Some("CmdOrCtrl+N"))?)
        .item(&item(app, "open", "Open…", Some("CmdOrCtrl+O"))?)
        .item(&item(app, "open-folder", "Open Folder…", None)?)
        .item(&item(
            app,
            "reopen-closed",
            "Reopen Closed File",
            Some("CmdOrCtrl+Shift+T"),
        )?)
        .separator()
        .item(&item(app, "save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item(
            app,
            "save-as",
            "Save As…",
            Some("CmdOrCtrl+Shift+S"),
        )?)
        .item(&item(app, "save-all", "Save All", Some("CmdOrCtrl+Alt+S"))?)
        .separator()
        .item(&item(app, "export-html", "Export as HTML…", None)?)
        .item(&item(app, "copy-html", "Copy as HTML", None)?)
        .item(&item(app, "print", "Print…", Some("CmdOrCtrl+P"))?)
        .separator()
        .item(&item(app, "close-file", "Close File", Some("CmdOrCtrl+W"))?);
    if !cfg!(target_os = "macos") {
        file = file
            .separator()
            .item(&item(app, "settings", "Settings…", Some("CmdOrCtrl+,"))?)
            .separator()
            .item(&item(app, "quit", "Quit", Some("CmdOrCtrl+Q"))?);
    }

    let view = SubmenuBuilder::new(app, "View")
        .item(&item(app, "view-editor", "Editor", Some("CmdOrCtrl+1"))?)
        .item(&item(app, "view-split", "Split", Some("CmdOrCtrl+2"))?)
        .item(&item(app, "view-preview", "Preview", Some("CmdOrCtrl+3"))?)
        .separator()
        .item(&item(
            app,
            "toggle-files",
            "Files",
            Some("CmdOrCtrl+Shift+E"),
        )?)
        .item(&item(
            app,
            "toggle-outline",
            "Outline",
            Some("CmdOrCtrl+Shift+O"),
        )?)
        .item(&item(
            app,
            "toggle-sidebar",
            "Toggle Sidebar",
            Some("CmdOrCtrl+\\"),
        )?)
        .separator()
        .item(&item(app, "zoom-in", "Zoom In", Some("CmdOrCtrl+="))?)
        .item(&item(app, "zoom-out", "Zoom Out", Some("CmdOrCtrl+-"))?)
        .item(&item(
            app,
            "zoom-reset",
            "Actual Size",
            Some("CmdOrCtrl+0"),
        )?)
        .separator()
        .item(&item(app, "toggle-theme", "Toggle Dark Theme", None)?)
        .build()?;

    let help = SubmenuBuilder::new(app, "Help")
        .item(&item(app, "shortcuts", "Keyboard Shortcuts", Some("F1"))?)
        .item(&item(app, "check-updates", "Check for Updates…", None)?)
        .separator()
        .item(&item(app, "release-notes", "Release Notes", None)?)
        .item(&item(app, "report-issue", "Report an Issue", None)?)
        .build()?;

    let menu = Menu::new(app)?;
    if cfg!(target_os = "macos") {
        let about = AboutMetadataBuilder::new()
            .name(Some("MarkPad"))
            .version(Some(app.package_info().version.to_string()))
            .build();
        let app_menu = SubmenuBuilder::new(app, "MarkPad")
            .item(&PredefinedMenuItem::about(
                app,
                Some("About MarkPad"),
                Some(about),
            )?)
            .separator()
            .item(&item(app, "settings", "Settings…", Some("CmdOrCtrl+,"))?)
            .separator()
            .item(&PredefinedMenuItem::services(app, None)?)
            .separator()
            .item(&PredefinedMenuItem::hide(app, None)?)
            .item(&PredefinedMenuItem::hide_others(app, None)?)
            .item(&PredefinedMenuItem::show_all(app, None)?)
            .separator()
            // Ours, not the system item, so quitting saves the session first.
            .item(&item(app, "quit", "Quit MarkPad", Some("CmdOrCtrl+Q"))?)
            .build()?;
        menu.append(&app_menu)?;
    }
    menu.append(&file.build()?)?;
    menu.append(&edit_menu(app)?)?;
    menu.append(&view)?;
    if cfg!(target_os = "macos") {
        let window = SubmenuBuilder::new(app, "Window")
            .item(&PredefinedMenuItem::minimize(app, None)?)
            .item(&PredefinedMenuItem::maximize(app, Some("Zoom"))?)
            .item(&PredefinedMenuItem::fullscreen(app, None)?)
            .build()?;
        menu.append(&window)?;
    }
    menu.append(&help)?;
    Ok(menu)
}

pub fn handle_event(app: &AppHandle, id: &str) {
    if id == "quit" {
        crate::quit::request_quit(app);
    } else {
        let _ = app.emit(MENU_EVENT, id);
    }
}

/// Print the page. Uses the native print dialog, from which a PDF can also be
/// saved; the frontend has already laid out only the document for print.
#[tauri::command]
pub fn print_document(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|err| err.to_string())
}
