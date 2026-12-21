# MarkPad Architecture

MarkPad is a cross-platform desktop app for editing Markdown (and the data
languages JSON, YAML and XML) with a live preview. This is the high-level map;
feature-level specs live under [`specs/`](../specs).

## Frontend

React 19 + TypeScript render the UI: the workspace (editor, preview, format
toolbar), the recent-files sidebar, and the app toolbar. State is plain React
state lifted into `App` — there is no global state library.

## Desktop Runtime

Tauri 2 provides the native shell, filesystem and dialog access, OS
file-association routing, and single-instance behavior. Session state — the
recents list, the active document, and unsaved drafts — is owned by the Rust
side (`src-tauri/src/session.rs`) and stored in the platform's standard
application-data directory. User preferences (theme, view mode, auto-save,
sidebar, split, zoom, font size …) live in `localStorage` behind the single
chokepoint `src/lib/preferences.ts`; the window's size and position are kept
by `tauri-plugin-window-state`.

Files are read and written by Rust commands, not a filesystem plugin:
`src-tauri/src/text_file.rs` detects the encoding (UTF-8 ± BOM, UTF-16, or
Windows-1252) and writes atomically through a temporary file, and
`src/lib/textFormat.ts` keeps line endings, so a save changes only what was
edited. Rename, trash and pasted images live in `file_ops.rs`.

The native menu (`src-tauri/src/menu.rs`) only forwards command ids to
`src/lib/menu.ts`; keyboard shortcuts are handled by the page on every
platform. Quitting goes through `quit.rs`, which asks the page to write the
session before the app exits.

## Updates

`tauri-plugin-updater` reads a signed `latest.json` from GitHub Releases and does
the platform-specific installing. `src/lib/updates.ts` holds the policy as a plain
state machine — when to check, what was skipped, and that drafts are stored before
anything is installed — and `src/lib/useUpdates.ts` connects it to the plugin and
to React. Restarting goes through the `restart_app` command, because only a
regular exit releases the single-instance lock. Bundles are signed in the release
workflow alone (`src-tauri/tauri.release.conf.json`), so a local `tauri build`
needs no key. rpm installs are only notified: the updater runs `rpm -U`, which
refuses unsigned packages on current Fedora.

## Outside Edits

Buffers live in memory, so a file rewritten by another program has to be noticed
before a save overwrites it. There is no filesystem watcher — that would mean a
new dependency and a per-platform backend for a workflow that is entirely "the
user comes back to MarkPad" — so the check is driven by window focus and by
activating a recents entry. `src/lib/externalChange.ts` holds the policy: stat the
path (`stat_text_file_by_path`), and only when the stamp moved, read it and
compare the bytes with what the buffer believes is on disk. Comparing content is
what keeps a touch, a same-bytes save, and MarkPad's own writes from raising a
false notice.

## Editor

CodeMirror 6 provides the editing surface for every language, with line numbers
and code folding. The per-language extensions live in a compartment, so a buffer
can switch between Markdown, JSON, YAML and XML (`src/lib/documentLanguage.ts`)
without losing its content or undo history. Markdown documents get the
formatting keymap and toolbar commands (`src/lib/formatActions.ts`); the
data languages get linting, folding, typing comforts
(`src/lib/jsonAutoEdit.ts`, `src/lib/yamlAutoEdit.ts`, `src/lib/xmlAutoEdit.ts`) and their own rewrite
actions, dispatched onto the view by `src/lib/dataActions.ts` over the pure text
transformations in `src/lib/jsonActions.ts`, `src/lib/yamlActions.ts` and
`src/lib/xmlActions.ts`. YAML's
rewrites and diagnostics go through the `yaml` package's document model, which is
what keeps comments and anchors alive across a Format. XML is validated with
`saxes`, and rewritten by moving slices of the source rather than by dumping a
parsed tree, so only layout whitespace can change.

## Markdown Rendering

markdown-it renders the preview HTML, stamping heading anchor ids for
in-document links; DOMPurify sanitizes every render before display. Scroll sync
between the editor and preview maps positions through source-line anchors
(`src/lib/scrollSync.ts`) rather than pixel ratios, so tall images and long
code blocks don't drift.

GitHub-style extras (front matter, task lists, alerts, math placeholders) are
markdown-it rules in `src/lib/markdownExtensions.ts`; code is highlighted with
highlight.js, and math is drawn with KaTeX, loaded on first use like the
diagram engines. Image sources go through `src/lib/previewImages.ts`, which
turns local paths into asset-protocol URLs and can block web images. Export and
print (`src/lib/exportHtml.ts`) render the document afresh in the light theme.

Copy buttons (`src/lib/codeCopy.ts`) are added to the rendered DOM afterwards.
Find in the preview (`src/lib/previewSearch.ts`) searches the displayed text and
paints matches with the CSS Custom Highlight API, which leaves that DOM alone.
The preview owns the search only when it is the sole pane; otherwise the editor
does, and the preview just highlights.

## Diagrams

A fenced block in a diagram language (`src/lib/diagrams.ts` decides which)
renders as a placeholder rather than as code, and `<Preview />` fills it in once
the markdown is in the DOM — the engines measure their labels against real
layout, and they are megabytes, so they are loaded with a dynamic import the
first time a document actually uses one. `src/lib/diagramRenderer.ts` owns the
engines, sanitizes their SVG, and caches results by source, theme and engine so
typing does not redraw the whole document; `src/lib/diagramMount.ts` owns the
DOM side. Both mermaid and Graphviz run in-process, keeping the app offline.

## State Management

Local React state first. Avoid global state libraries until necessary.

## Design Goals

- Lightweight
- Easy to understand
- Easy to contribute to
- AI-friendly project structure
