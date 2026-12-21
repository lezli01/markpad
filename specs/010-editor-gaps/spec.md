# Feature Specification: Closing the Editor's Gaps

**Feature Branch**: `feat/editor-gaps`

**Created**: 2026-12-21

**Status**: Implemented

**Input**: User description: "What functionalities and behaviours are missing
from this editor that should be there? … Cover all on one new branch."

## Overview

A review of MarkPad against what people expect from a desktop Markdown editor
found bugs that could lose or change data, preview features most Markdown
renderers have, missing editor basics, file operations, and missing app chrome.
This spec covers fixing all of them on one branch, in one commit per area.

## Requirements

### Files keep what they are (data safety)

- **FR-001**: Saving keeps a file's encoding (UTF-8, UTF-8 with BOM, UTF-16 LE/BE,
  or Windows-1252 as a fallback for non-UTF-8 text) and its line endings (LF or
  CRLF, by majority). The status bar shows both, and either can be changed.
- **FR-002**: A save never leaves a half-written file: it writes a temporary file
  beside the target and renames it into place, keeping permissions and following
  symlinks, and falls back to writing in place when the folder is not writable.
- **FR-003**: A file that is not text (it contains NUL bytes) is refused with a
  clear message instead of opening as garbage.
- **FR-004**: Auto-save covers every file with unsaved edits, not only the active
  one.
- **FR-005**: Quitting (window close, Quit menu item, ⌘Q) writes the session
  first, waiting at most a few seconds.

### Preview

- **FR-010**: Relative and absolute local images display. Web images load unless
  turned off in Settings; a blocked image keeps its source for inspection.
- **FR-011**: Fenced code is syntax-highlighted, in the preview and, by language,
  in the editor.
- **FR-012**: YAML front matter is shown as a block, not rendered as Markdown.
- **FR-013**: Task lists (clicking a box edits the source), footnotes, definition
  lists, emoji shortcodes, GitHub alerts (`> [!NOTE]` …), and `$…$` / `$$…$$` math
  rendered with KaTeX, loaded only when a document has math.

### Editor

- **FR-020**: Markdown syntax highlighting; Tab and Shift+Tab indent; brackets
  and quotes pair; pasting a URL over a selection makes a link; pasting an image
  saves it to `assets/` beside the document and links it.
- **FR-021**: Find and replace with match case, whole word and regular
  expression, in the editor and (find only) in the preview.
- **FR-022**: Status bar with line and column, word count and reading time,
  encoding and line endings; Go to line (Ctrl+G, `line` or `line:column`).
- **FR-023**: Spellcheck in Markdown and editor font size, both in Settings.

### Files and folders

- **FR-030**: Save As for any document; Save All; Rename; Move to Trash; Reopen
  closed file (Mod+Shift+T, the last 20); Close file (Mod+W); files dropped on the
  window open.
- **FR-031**: A file tree of a chosen folder in the sidebar (Mod+Shift+E), loaded
  a level at a time. The folder is remembered and shared with folder search.
- **FR-032**: Folder and open-file search take match case, whole word, regular
  expression, and (folder) include/exclude globs; results follow typing. Replace
  all across the results opens the changed files as unsaved documents to review.
- **FR-033**: Export as a standalone HTML page, Copy as HTML, and Print (Mod+P),
  which also saves PDFs through the system print dialog. Print and export always
  use the light theme and draw every diagram and formula.

### App

- **FR-040**: A native menu bar on every platform. Shortcuts are handled by the
  page; on macOS the menu's accelerators fire only for keys the page leaves alone,
  and on Windows and Linux the menu just shows them.
- **FR-041**: Settings (Mod+,): theme (System, Light, Dark), zoom, font size,
  spellcheck, auto-save, web images, update checks.
- **FR-042**: A keyboard shortcuts reference (F1). Mod+1/2/3 switch view mode;
  Mod+= / Mod+- / Mod+0 zoom; Ctrl+Tab and Ctrl+PageUp/PageDown cycle files.
- **FR-043**: The divider between editor and preview drags (and moves with the
  arrow keys; a double-click evens it out). The split, and the window's size,
  position and maximized state, are remembered.

## Out of scope

- Replace in the preview-only view (the preview is not editable).
- Exporting other formats than HTML and PDF (e.g. DOCX).
- Encodings beyond those in FR-001.

## Success Criteria

- **SC-001**: Opening and saving a CRLF, BOM or UTF-16 file (with consistent line
  endings) without editing it
  leaves it byte-for-byte identical.
- **SC-002**: Every new command is reachable from the menu and from the keyboard.
- **SC-003**: `npm test`, `npm run lint`, `npm run build`, `cargo fmt --check`,
  `cargo clippy -D warnings` and `cargo test` pass.
