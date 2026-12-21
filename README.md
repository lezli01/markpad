<p align="center">
  <img src="public/favicon.svg" alt="MarkPad logo" width="96">
</p>

<h1 align="center">MarkPad</h1>

<p align="center">
  <strong>A lightweight, cross-platform Markdown editor with live preview.</strong>
</p>

<p align="center">
  Edit Markdown on the left, see it rendered on the right — with a recent-files<br>
  sidebar, workspace search, JSON, YAML and XML editing, light/dark theming, auto-save,<br>
  and OS file-association handling, in a small native <code>Tauri</code> app for Windows, Linux, and macOS.
</p>

<p align="center">
  <a href="https://github.com/lezli01/markpad/actions/workflows/ci.yml"><img src="https://github.com/lezli01/markpad/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/lezli01/markpad/releases"><img src="https://img.shields.io/github/v/release/lezli01/markpad?sort=semver" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://www.buymeacoffee.com/lezli01"><img src="https://img.shields.io/badge/Buy_Me_a_Coffee-ffdd00?logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee"></a>
</p>

<p align="center">
  <a href="#why-markpad">Why</a> &bull;
  <a href="#features">Features</a> &bull;
  <a href="#quick-start">Quick Start</a> &bull;
  <a href="#contributing">Contributing</a> &bull;
  <a href="docs/architecture.md">Architecture</a>
</p>

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/markdown-dark.png">
  <img src="docs/images/markdown-light.png" alt="MarkPad searching a Markdown document: the in-app find bar shows one of three matches for preview, every match is highlighted in the line-numbered editor, and the live rendered preview appears alongside it">
</picture>

## Why MarkPad?

Most Markdown editors ask for a tradeoff: a heavyweight Electron app that ships a
whole browser to render a text file, a web app that wants your documents in the
cloud, or a bare editor with no live preview at all.

MarkPad is the small, local-first alternative — a native desktop app that opens
quickly, keeps every file on your machine, and shows your Markdown rendered side
by side as you type. A recent-files sidebar, open-file and folder-wide search, a
one-click formatting toolbar, light/dark theming, optional auto-save, and real OS
file-association handling make it usable day to day, without the bloat.

It is released under the [MIT License](LICENSE) and created by `lezli01` at
[lezli01.is-a.dev](https://lezli01.is-a.dev). Contributions are welcome — see
[Contributing](#contributing).

## Features

Open a `.md` file and MarkPad treats editing and previewing as first-class,
side-by-side work:

- **Live split-pane preview.** Edit Markdown in a line-numbered editor on the left, see it rendered on the right. Drag the divider to give either side more room; the split is remembered.
- **Rich Markdown preview.** Local images (relative or absolute paths), syntax-highlighted code, task lists you can tick in the preview, footnotes, definition lists, emoji shortcodes, GitHub alerts (`> [!NOTE]`), YAML front matter shown as a block, and `$…$` / `$$…$$` math rendered with KaTeX, which loads only when a document has math.
- **Markdown editing comforts.** Syntax highlighting (fenced code by language), Tab and Shift+Tab indent, paired brackets and quotes, pasting a URL over selected text makes a link, and pasting an image saves it to an `assets/` folder beside the document and links it. Spellcheck and the font size are in Settings.
- **Synced scrolling.** In split view the panes follow each other — scroll either one and the other tracks the same part of the document, staying aligned even across tall images and long code blocks.
- **Find in the active document.** Use the toolbar magnifier or `Ctrl/⌘+F` to open MarkPad's own search bar instead of the webview's full-interface find. Every match is highlighted with a live position/count; `Enter` and `Shift+Enter` move forward and backward with wraparound, and `Escape` closes search. Match case, whole word, and regular expression toggles sit in the field, and the chevron (or `Ctrl+H`, `⌘⌥F` on macOS) opens Replace and Replace all. In preview-only mode it searches the rendered text instead, so `**bold** text` is found as `bold text`; in split view the preview highlights its matches alongside the editor's.
- **Search across open files or a folder.** Open the dedicated search sidebar from the toolbar or with `Ctrl/⌘+Shift+F`. It searches every file currently open in MarkPad by default — including unsaved drafts and edits — or you can switch to a selected folder and scan every Markdown, JSON, YAML, and XML file beneath it (SVGs are left out, as their path data would drown the results). Results are grouped by file with paths, matching line numbers, and text previews; selecting one activates the file and places the cursor on that line, or in preview-only mode scrolls to it and briefly highlights the block. Results follow your typing; match case, whole word, and regular expression apply here too, and folder search can be narrowed with include/exclude patterns (`docs/**, *.md`). **Replace all** changes every result, leaving the changed files open as unsaved documents to review and save.
- **File tree.** Browse the chosen folder from the sidebar (`Ctrl/⌘+Shift+E`) and click a document to open it. The folder is remembered, and folder search uses the same one.
- **Status bar and Go to line.** The status bar shows line and column, word count and reading time, and the file's encoding and line endings. `Ctrl+G` jumps to a line (`42` or `42:7`).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/search-dark.png">
  <img src="docs/images/search-light.png" alt="MarkPad file search sidebar with Open files selected: a search for open file finds three matching lines across two unsaved drafts beside the editor and preview">
</picture>

- **Document outline.** Open the outline sidebar from the toolbar or with `Ctrl/⌘+Shift+O` to browse every heading of the current Markdown file as an indented table of contents that updates as you type. Clicking a heading jumps straight to it — the editor puts it at the top of the view, and the preview follows in split and preview modes.
- **In-document link navigation.** Headings get anchor ids, so clicking an in-page link in the preview — like a table of contents `[Section](#section)` — smooth-scrolls to that heading within the preview pane.
- **Links open where they belong.** Web and mail links in the preview open in your default browser or mail app, and links to other Markdown, JSON, YAML, or XML files (`[Guide](docs/guide.md)`) open them in markpad, resolved relative to the current file. The markpad window itself only ever shows markpad: links, forms, and pop-ups can never turn it into a browser.
- **Diagrams from fenced code.** A ` ```mermaid ` block renders as a diagram in the preview — flowcharts, sequence, class, state, ER, gantt, pie, mindmap, timeline, git graphs and the rest of [Mermaid](https://mermaid.js.org/)'s catalogue — and ` ```dot ` (or `graphviz`, `gv`) renders [Graphviz](https://graphviz.org/) DOT source. Both engines run entirely on your machine, follow the app's light/dark theme, and load only when a document actually has a diagram in it. Source that does not parse shows the engine's message inline with the block, so a half-typed diagram never blanks the preview.
- **Copy code from the preview.** Hover a code block or diagram in the preview for a copy button in its corner. It copies the block exactly, or the diagram's source, without the final newline — so a command pasted into a terminal waits for you to press Enter.
- **Formatting toolbar.** One-click Markdown formatting from the editor header — bold, italic, strikethrough, inline code, headings, bullet/numbered lists, quotes, links, images, code blocks, diagrams, tables, and horizontal rules — with shortcuts for the common ones (`Ctrl/⌘+B`, `+I`, `+E`, `+K`, and more). Buttons toggle the mark off when reapplied and light up to show the formatting at the cursor.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/diagram-dark.png">
  <img src="docs/images/diagram-light.png" alt="MarkPad rendering a diagram: a mermaid flowchart fence in the editor on the left, drawn on the right as a left-to-right graph from Upload API through a Work queue cylinder to a Scanner that branches to Object store, Quarantine, and Audit log">
</picture>

- **Three view modes.** Editor-only, preview-only, or side-by-side (`Ctrl/⌘+1`, `2`, `3`) — switch at any time without losing the editor's content, selection, or undo history.
- **JSON file support.** Open a `.json` file (or switch any buffer with the pane-header language toggle) for syntax highlighting, live validation, line numbers, and collapse/expand of objects and arrays — plus one-click Format (2-space indent, `Shift+Alt+F`), Minify, and Sort keys. JSON documents are editor-only; the Markdown preview and format toolbar step aside while one is active.
- **JSON typing comforts.** In a JSON document the editor fills in the punctuation as you type: `{`, `[` and `"` bring their closing partner, typing the closer steps over it, and Backspace between an empty pair removes both. Property names and string values get their quotes from the first character typed — `true`, `false`, `null` and numbers stay bare — and the separating comma appears with the first character of the next member, so a half-finished document is still valid JSON. Typing `:` at the end of a key steps out of the quotes, `}` and `]` re-indent their line, and JSON pasted into an empty buffer is pretty-printed. Every automatic insertion undoes on its own with `Ctrl+Z`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/json-dark.png">
  <img src="docs/images/json-light.png" alt="MarkPad editing JSON: the editor fills the window with line numbers and a folded settings object, the pane header offers Format, Minify, Sort keys, Collapse all, and Expand all next to the JSON language toggle, and the view-mode switcher is disabled while the preview steps aside">
</picture>

- **YAML file support.** Open a `.yaml` or `.yml` file — a workflow, a compose file, a manifest — for syntax highlighting, live validation with the parser's own message, line numbers, and collapse/expand of mappings, sequences and block literals, plus one-click Format (2-space indent, `Shift+Alt+F`) and Sort keys. Both rewrite actions go through a real YAML document model, so comments, anchors, aliases, tags, block literals and multi-document `---` files come back out intact. Like JSON, YAML documents are editor-only.
- **YAML typing comforts.** Enter carries the shape of the line above it: a `- ` item opens the next item at the same indent, an item left empty ends the list and steps back out to the level the sequence hangs off, and a key with no value yet opens its block one level in. Typing `:` after a bare key adds the space YAML requires — `key:value` is a single scalar, not a mapping — brackets and quotes pair as in JSON, and JSON pasted into an empty YAML buffer lands as YAML. Every automatic insertion undoes on its own with `Ctrl+Z`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/yaml-dark.png">
  <img src="docs/images/yaml-light.png" alt="MarkPad editing a YAML workflow: the editor fills the window with line numbers, a comment, highlighted keys, a quoted tag pattern, an &amp;defaults anchor and a folded build job, while the pane header offers Format, Sort keys, Collapse all, and Expand all next to the YAML language toggle and the view-mode switcher is disabled">
</picture>

- **XML file support.** Open an `.xml`, `.xsd`, `.xsl`, `.xslt`, `.svg`, or `.plist` file for syntax highlighting, live well-formedness checks, line numbers, and collapse/expand of elements, plus one-click Format (2-space indent, `Shift+Alt+F`) and Minify. Both only touch whitespace between elements: mixed text, CDATA, comments, `xml:space="preserve"` content, and the way you wrote your tags stay as they are. Like JSON and YAML, XML documents are editor-only.
- **XML typing comforts.** Typing `>` adds the closing tag and `</` completes the open one, quotes pair inside tags but not in text, Enter between two tags opens an indented line, and XML pasted into an empty buffer is formatted. Every automatic insertion undoes on its own with `Ctrl+Z`.
- **Recent files sidebar.** A left-hand panel lists up to 50 recently opened items — most-recent first, with modified files pinned to the top and marked. Click one to open it; modified and untitled documents keep their unsaved edits, cursor, and scroll position.
- **Recents context menu.** Right-click an entry for its full path, Copy full path, Copy file name, Reveal in file manager, and the bulk closes — Close, Close others, Close all above, Close all below, Close all saved, and Close all. Bulk closes skip anything with unsaved edits, so they never open a prompt and never lose a draft; each entry shows how many items it would close and greys out at zero.
- **Collapsible, resizable sidebar.** Drag the divider to resize the recent-files or search panel, or hide it entirely for distraction-free writing with the toolbar toggle or `Ctrl+\`; the width and collapsed state persist.
- **New empty file.** Start a fresh Markdown document from the toolbar or `Ctrl+N` / `⌘N`; it appears in the recents list as an untitled draft, and the first Save prompts for a path.
- **Light and dark theme.** Follows the operating system's appearance by default, with a toggle in the toolbar and a fixed choice in Settings.
- **Menu bar, Settings, and shortcuts.** A native menu on every platform; Settings (`Ctrl/⌘+,`) for theme, zoom, font size, spellcheck, auto-save, web images and update checks; and a keyboard shortcuts reference on `F1`. `Ctrl/⌘+=`, `-` and `0` zoom the window.
- **Export and print.** Export as a standalone HTML page, copy the rendered document as rich text (Copy as HTML), or print it (`Ctrl/⌘+P`) — the system print dialog also saves a PDF.
- **Open files from disk.** Native file picker biased toward `.md`, `.markdown`, `.json`, `.yaml`, `.yml`, and the XML family, with a fallback to all files.
- **Open files from your file manager.** Set MarkPad as the default for `.md`, `.json`, `.yaml`, or `.xml` and a double-click opens MarkPad (or routes to the running instance).
- **One window per user.** MarkPad runs as a single instance; new file requests bring the existing window to the foreground.
- **Save back to disk.** Save, Save As (`Ctrl/⌘+Shift+S`) and Save All (`Ctrl/⌘+Alt+S`), with a modified indicator in the recents list. Files keep their encoding (UTF-8 with or without BOM, UTF-16, or Windows-1252) and line endings (LF or CRLF), shown and changeable in the status bar, and each save is written to a temporary file first so a crash can't leave half a file.
- **Manage files.** Rename and Move to trash from the recents menu, close with `Ctrl/⌘+W`, reopen the last closed file with `Ctrl/⌘+Shift+T`, move between files with `Ctrl+Tab`, and drop files on the window to open them.
- **Optional auto-save.** Tick the box once and edits land on disk shortly after you stop typing, in every open file with a path.
- **Unsaved-change guard.** Closing an item only drops it from the recents list; the file on disk is untouched. Closing one that has unsaved edits prompts to Save, Discard, or Cancel so reflex clicks don't lose work.
- **Notices outside edits.** Change an open file in another program and MarkPad tells you when you come back to the window, offering **Reload from disk** or **Keep my version**; other open files that changed are marked in the recents list. A file merely touched, or saved with the same content, says nothing. Auto-save pauses until you answer, so it can never overwrite the other program's work behind your back, and a file deleted out from under you says so rather than offering a reload — your copy stays open, and saving writes the file again.
- **Resumes where you left off.** Your recent-files list and the active document are restored on launch — including unsaved drafts and untitled documents, whose contents are saved locally so edits survive a restart. Files that have been moved or deleted are dropped when reopened.
- **Persistent preferences.** Settings, view mode, the split, the sidebar's width and collapsed state, and the window's size and position are remembered between launches, stored locally.
- **In-app updates.** When a newer version is out, MarkPad offers it once you pause typing, downloads it while you keep writing, and restarts only when you say so — unsaved drafts included. Choose **Later** or **Skip this version** to put it off. If you installed the `.rpm`, MarkPad tells you about the update but opens the download page instead of installing it. Versions up to 0.14.1 can't do this yet, so download the next release by hand once from the [releases page](https://github.com/lezli01/markpad/releases/latest).
- **Responsive layout.** Side-by-side on a normal window, stacks vertically at narrow widths.
- **Safe preview.** Rendered HTML is sanitized with DOMPurify before display — diagram SVG included, since it is generated from the same untrusted document.

## Built With

- [Tauri 2](https://tauri.app/) — native desktop shell and filesystem access
- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vitejs.dev/) — dev server and build
- [CodeMirror 6](https://codemirror.net/) — editor
- [markdown-it](https://github.com/markdown-it/markdown-it) — Markdown rendering, with its footnote, definition list and emoji plugins
- [highlight.js](https://highlightjs.org/) — code highlighting in the preview
- [KaTeX](https://katex.org/) — math
- [yaml](https://eemeli.org/yaml/) — YAML parsing, validation, and comment-preserving rewrites
- [saxes](https://github.com/lddubeau/saxes) — XML validation
- [Mermaid](https://mermaid.js.org/) — diagrams from ` ```mermaid ` blocks
- [@viz-js/viz](https://github.com/mdaines/viz-js) — Graphviz, compiled to run in the app
- [DOMPurify](https://github.com/cure53/DOMPurify) — preview sanitization
- [Tailwind CSS](https://tailwindcss.com/) — styling

For a high-level overview, see [`docs/architecture.md`](docs/architecture.md).

## Quick Start

Prerequisites: Node.js LTS, npm, Rust + Cargo, and Tauri 2's
[platform prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

Install dependencies:

```sh
npm ci
```

Launch the desktop app:

```sh
npm run tauri dev
```

Or run just the frontend in a browser:

```sh
npm run dev
```

## Development Checks

Frontend:

```sh
npm test
npm run lint
npm run build
```

Rust / Tauri (from `src-tauri/`):

```sh
cargo fmt --all --check
cargo clippy --all-targets --all-features -- -D warnings
cargo check --all-targets --all-features
cargo test
```

## Project Layout

```text
src/             React + TypeScript UI (editor, preview, workspace, toolbar, recents/search panels)
src-tauri/       Rust crate for the Tauri runtime, sessions, file routing, and workspace search
specs/           Feature specifications (one folder per feature)
docs/            Architecture notes and supporting docs
```

## Privacy

MarkPad is local-first. Files stay on your machine and the application does not
send your content over the network. Preferences are stored in the local browser
storage of the desktop runtime. Session state — your recent-files list, the active
document, and any unsaved drafts — is stored locally in your platform's standard
application-data directory, and is never sent anywhere.

MarkPad makes one kind of network request of its own: shortly after launch and once a
day while open, it asks GitHub whether a newer version exists. The request contains
nothing about you or your documents, though GitHub sees your IP address as with any
download. To turn it off, open the updates button in the toolbar and untick **Check
for updates automatically**; **Check now** still works. Updates are downloaded and
installed only when you choose to.

Images in a document that point at the web (`![](https://…)`) are loaded by the
preview, as in any Markdown viewer, which tells that image's server your IP address
and that the image was viewed. To stop that, open **Settings** and untick **Load
images from the web**; such images then show as blocked. Exported HTML follows the
same setting.

## Project Status

Early development, but already usable day-to-day. The split-pane workspace, the
recent-files sidebar with draft persistence, file open/save, view modes, theming,
auto-save, find and replace, folder-wide search and file tree, export and print, JSON, YAML and XML editing with formatting and
folding, OS file-association handling, single-instance routing, outside-edit
detection, and session restore are working today. Specs for shipped and
in-progress features live under
[`specs/`](specs); open issues and follow-ups are in the
[issue tracker](https://github.com/lezli01/markpad/issues).

## Contributing

Contributions of every size are welcome — bug reports, docs, new features, and
test cases. MarkPad is spec-driven and intentionally contributor-friendly: every
meaningful feature begins with a short spec under [`specs/`](specs) and clear
acceptance criteria before implementation. Start here:

- Read the [Contributing guide](CONTRIBUTING.md) for development setup, the
  issue-to-PR workflow, and the checks expected before a pull request.
- Be a good neighbor: this project follows a
  [Code of Conduct](CODE_OF_CONDUCT.md).
- Have a question or an idea? Open a
  [Discussion](https://github.com/lezli01/markpad/discussions).
- Found a bug or want a feature? Open an
  [issue](https://github.com/lezli01/markpad/issues/new/choose).

Releases are automated with
[release-please](https://github.com/googleapis/release-please), so pull requests
use [Conventional Commits](https://www.conventionalcommits.org/) titles. Details
are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

MarkPad is local-first and sanitizes all rendered HTML before display, so its
attack surface is small — but security reports are taken seriously. Please do not
open a public issue for suspected vulnerabilities; report them privately via
GitHub's private vulnerability reporting for this repository. See
[SECURITY.md](SECURITY.md) for details.

## License

MarkPad is released under the [MIT License](LICENSE). © 2026 lezli01.
