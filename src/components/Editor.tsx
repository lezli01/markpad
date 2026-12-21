import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import {
  Compartment,
  EditorState,
  Prec,
  type StateEffect,
} from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  selectAll,
  undo,
} from "@codemirror/commands";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages as codeLanguages } from "@codemirror/language-data";
import { json, jsonLanguage, jsonParseLinter } from "@codemirror/lang-json";
import { yaml, yamlLanguage } from "@codemirror/lang-yaml";
import { xml, xmlLanguage } from "@codemirror/lang-xml";
import { linter } from "@codemirror/lint";
import {
  foldGutter,
  foldKeymap,
  HighlightStyle,
  language as languageFacet,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  type FormatAction,
  getActiveFormatActions,
  markdownFormattingKeymap,
  runFormatAction,
} from "../lib/formatActions";
import {
  isDataLanguage,
  type DocumentLanguage,
} from "../lib/documentLanguage";
import { runDataAction, type DataAction } from "../lib/dataActions";
import { toggleTaskInLine } from "../lib/markdownExtensions";
import { linkForPaste } from "../lib/pasteLink";
import type { CursorInfo } from "./StatusBar";
import { jsonTypingExtensions } from "../lib/jsonAutoEdit";
import { xmlDiagnostics } from "../lib/xmlActions";
import { xmlTypingExtensions } from "../lib/xmlAutoEdit";
import { yamlDiagnostics } from "../lib/yamlActions";
import { yamlTypingExtensions } from "../lib/yamlAutoEdit";
import {
  clearDocumentSearch,
  documentSearchExtension,
  getDocumentSearchStatus,
  moveDocumentSearch,
  replaceAllDocumentMatches,
  replaceDocumentMatch,
  setDocumentSearch,
  DEFAULT_SEARCH_OPTIONS,
  type SearchOptions,
  type SearchStatus,
} from "../lib/documentSearch";

export type EditorHandle = {
  getState(): EditorState;
  setState(state: EditorState): void;
  getScrollSnapshot(): StateEffect<unknown>;
  applyScrollSnapshot(effect: StateEffect<unknown>): void;
  format(action: FormatAction): void;
  runDataAction(action: DataAction): void;
  /** Select the match nearest the caret, or nearest `fromLine` when given. */
  search(query: string, fromLine?: number, options?: SearchOptions): SearchStatus;
  /** Replace the selected match and move on; see replaceDocumentMatch. */
  replace(replacement: string): SearchStatus;
  /** Replace every match; returns how many. */
  replaceAll(replacement: string): number;
  findNext(): SearchStatus;
  findPrevious(): SearchStatus;
  clearSearch(): void;
  /** Source line of the selected match, or of the top of the viewport. */
  getSearchLine(): number | null;
  getSelectedText(): string;
  focus(): void;
  /** Put the caret at the start of a line and scroll it into view: centred
      by default, or at the top for `"start"` (a heading jumped to from the
      outline, so its section reads downward from there). */
  revealLine(lineNumber: number, align?: "center" | "start"): void;
  getScrollTop(): number;
  /** Source line shown at the top of the viewport, or null before mount. */
  getSyncLine(): number | null;
  scrollToSyncLine(line: number): void;
  /** Flip the `[ ]` / `[x]` of the task list item on a 1-based line. */
  toggleTask(lineNumber: number): void;
  /** Put the caret at a 1-based line and column (both clamped) and centre it. */
  goTo(lineNumber: number, column: number): void;
  /** Replace the selection with `text` as one undoable edit. */
  insertText(text: string): void;
  /** Run an Edit menu command against the editor (Windows and Linux menus). */
  runEdit(command: "undo" | "redo" | "selectAll"): void;
};

type EditorProps = {
  value: string;
  language: DocumentLanguage;
  onChange: (next: string) => void;
  onActiveFormatsChange?: (active: FormatAction[]) => void;
  /** Outcome of every data-language action: a parse-error message, or null on
      success so the app can clear a previously shown banner. The editor pane has
      no chrome of its own for messages. */
  onDataActionResult?: (error: string | null) => void;
  /** Active app-level query, reapplied after an external document replacement. */
  searchQuery?: string;
  searchOptions?: SearchOptions;
  /** Keeps the find bar's match counter in sync while the document changes. */
  onSearchResultChange?: (status: SearchStatus) => void;
  /** Fired on every scroll of the editor, user-driven or programmatic. */
  onScroll?: () => void;
  /** Store an image pasted into a Markdown document; resolves to the text to
      insert (a Markdown image link), or null when nothing should be. */
  onPasteImage?: (image: Blob) => Promise<string | null>;
  /** Caret position and selection size, for the status bar. */
  onCursorChange?: (cursor: CursorInfo) => void;
  /** Browser spell checking, for Markdown prose only. */
  spellcheck?: boolean;
  /** Editor text size in px. */
  fontSize?: number;
};

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--text)",
    backgroundColor: "transparent",
  },
  // Drop CodeMirror's default dotted focus outline (the "select rectangle"
  // around the whole editor). Focus is already obvious from the caret; the
  // outline just clutters the flat, edge-to-edge pane.
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    fontFamily:
      'ui-monospace, "SF Mono", Monaco, Menlo, Consolas, "Liberation Mono", monospace',
    lineHeight: "1.6",
  },
  ".cm-content": {
    caretColor: "var(--accent)",
    padding: "0.5rem 0",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--accent)",
  },
  ".cm-searchMatch": {
    backgroundColor: "var(--accent-soft)",
    borderRadius: "2px",
    boxShadow: "inset 0 0 0 1px var(--accent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--selection)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    {
      backgroundColor: "var(--selection)",
    },
  ".cm-gutters": {
    backgroundColor: "transparent",
    borderRight: "none",
    color: "var(--muted)",
  },
  ".cm-activeLineGutter, .cm-activeLine": {
    backgroundColor: "transparent",
  },
  // The rules below only apply in the data languages (markdown states include
  // no fold or lint extensions).
  ".cm-foldGutter .cm-gutterElement": {
    cursor: "pointer",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--accent-soft)",
    color: "var(--accent)",
    border: "none",
    borderRadius: "0.25rem",
    padding: "0 0.4em",
    margin: "0 0.2em",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--panel)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    borderRadius: "0.375rem",
  },
});

// Syntax token colors come from CSS variables so the light/dark palettes in
// styles.css stay the single source of truth for theming.
const jsonHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--syntax-key)" },
  { tag: tags.string, color: "var(--syntax-string)" },
  { tag: tags.number, color: "var(--syntax-number)" },
  { tag: [tags.bool, tags.null], color: "var(--syntax-literal)" },
  { tag: [tags.separator, tags.bracket], color: "var(--muted)" },
]);

// The YAML parser reports what the grammar can know: a plain scalar is content
// whether it reads as a number or a word, so only quoted scalars are strings and
// there is no number or boolean token to color. Anchors, aliases and tags share
// the literal color — all three are references rather than data.
const yamlHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--syntax-key)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--syntax-string)" },
  { tag: tags.comment, color: "var(--syntax-comment)" },
  { tag: [tags.labelName, tags.typeName], color: "var(--syntax-literal)" },
  {
    tag: [
      tags.separator,
      tags.punctuation,
      tags.bracket,
      tags.meta,
      tags.keyword,
    ],
    color: "var(--muted)",
  },
]);

// Tag names share the key color and attribute names the literal one, so the two
// stay apart inside a tag.
const xmlHighlightStyle = HighlightStyle.define([
  { tag: tags.tagName, color: "var(--syntax-key)" },
  { tag: tags.attributeName, color: "var(--syntax-literal)" },
  {
    tag: [tags.attributeValue, tags.special(tags.string)],
    color: "var(--syntax-string)",
  },
  { tag: tags.character, color: "var(--syntax-number)" },
  { tag: tags.comment, color: "var(--syntax-comment)" },
  {
    tag: [tags.angleBracket, tags.definitionOperator, tags.meta],
    color: "var(--muted)",
  },
]);

// Markdown source: structure is shown with weight and colour rather than size,
// so lines keep the even rhythm of a code editor. Code inside fences gets the
// same token colours as the data languages.
const markdownHighlightStyle = HighlightStyle.define([
  { tag: tags.heading, fontWeight: "700", color: "var(--syntax-key)" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--accent)" },
  { tag: tags.url, color: "var(--muted)", textDecoration: "underline" },
  { tag: tags.monospace, color: "var(--syntax-string)" },
  { tag: tags.quote, color: "var(--muted)", fontStyle: "italic" },
  {
    tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName],
    color: "var(--muted)",
  },
  { tag: tags.meta, color: "var(--muted)" },
  // Code in fenced blocks (via @codemirror/language-data).
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: "var(--syntax-key)" },
  { tag: [tags.string, tags.regexp, tags.special(tags.string)], color: "var(--syntax-string)" },
  { tag: [tags.number, tags.integer, tags.float], color: "var(--syntax-number)" },
  {
    tag: [tags.bool, tags.null, tags.atom, tags.typeName, tags.className],
    color: "var(--syntax-literal)",
  },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--syntax-key)" },
]);

// Brackets and double quotes pair in prose; single quotes and backticks do not
// — one is an apostrophe far more often than a quote, and pairing backticks
// fights typing a ``` fence.
const markdownBrackets = markdownLanguage.data.of({
  closeBrackets: { brackets: ["(", "[", "{", '"'] },
});

/**
 * Pasting a URL over selected text links the text instead of replacing it —
 * the gesture most Markdown editors share. One undo step restores the plain
 * text. Anything else pastes normally (see linkForPaste).
 */
const pasteLinkOverSelection = EditorView.domEventHandlers({
  paste(event, view) {
    const range = view.state.selection.main;
    if (view.state.selection.ranges.length !== 1) return false;
    const insert = linkForPaste(
      view.state.sliceDoc(range.from, range.to),
      event.clipboardData?.getData("text/plain") ?? "",
    );
    if (insert === null) return false;
    event.preventDefault();
    view.dispatch({
      changes: { from: range.from, to: range.to, insert },
      selection: { anchor: range.from + insert.length },
      userEvent: "input.paste",
    });
    return true;
  },
});

// Which language a state was built with. Identity check against the language
// facet, so snapshot-restored states report correctly without extra tracking.
function stateLanguage(state: EditorState): DocumentLanguage {
  const facet = state.facet(languageFacet);
  if (facet === jsonLanguage) return "json";
  if (facet === yamlLanguage) return "yaml";
  if (facet === xmlLanguage) return "xml";
  return "markdown";
}

// The per-language extension set lives in a compartment so a language toggle
// on the same document reconfigures in place — undo history, selection, and
// scroll survive. A full setState is reserved for real document swaps.
const perLanguageConf = new Compartment();

// User preferences that can change under an open document: reconfigured in
// place, like the language, so they never cost the undo history.
const preferenceConf = new Compartment();

// One theme per size, built once: each EditorView.theme call mounts a new
// stylesheet.
const fontSizeThemes = new Map<number, ReturnType<typeof EditorView.theme>>();
function fontSizeTheme(size: number) {
  let theme = fontSizeThemes.get(size);
  if (!theme) {
    theme = EditorView.theme({ ".cm-scroller": { fontSize: `${size}px` } });
    fontSizeThemes.set(size, theme);
  }
  return theme;
}

function preferenceExtensions(
  lang: DocumentLanguage,
  spellcheck: boolean,
  fontSize: number,
) {
  return [
    fontSizeTheme(fontSize),
    EditorView.contentAttributes.of({
      spellcheck: spellcheck && lang === "markdown" ? "true" : "false",
    }),
  ];
}

// jsonParseLinter flags an empty buffer ("Unexpected end of JSON input" at
// offset 0); a brand-new empty JSON draft shouldn't open with an error.
const jsonLinter = linter((view) =>
  view.state.doc.toString().trim() === "" ? [] : jsonParseLinter()(view),
);

const yamlLinter = linter((view) => yamlDiagnostics(view.state.doc.toString()));

const xmlLinter = linter((view) => xmlDiagnostics(view.state.doc.toString()));

function applyPreferencesWith(
  view: EditorView,
  spellcheck: boolean,
  fontSize: number,
): void {
  view.dispatch({
    effects: preferenceConf.reconfigure(
      preferenceExtensions(stateLanguage(view.state), spellcheck, fontSize),
    ),
  });
}

const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  {
    value,
    language,
    onChange,
    onActiveFormatsChange,
    onDataActionResult,
    searchQuery,
    searchOptions = DEFAULT_SEARCH_OPTIONS,
    onSearchResultChange,
    onScroll,
    spellcheck = false,
    fontSize = 14,
    onCursorChange,
    onPasteImage,
  },
  ref,
) {
  const onPasteImageRef = useRef(onPasteImage);
  useEffect(() => {
    onPasteImageRef.current = onPasteImage;
  }, [onPasteImage]);

  // An image on the clipboard (a screenshot) is stored beside the document and
  // linked where the caret is. The handler answers synchronously, so the
  // insertion lands once the file is written, at the caret as it is then.
  const pasteImage = useMemo(
    () =>
      EditorView.domEventHandlers({
        paste(event, view) {
          const handler = onPasteImageRef.current;
          const files = [...(event.clipboardData?.files ?? [])];
          const image = files.find((file) => file.type.startsWith("image/"));
          if (!handler || !image) return false;
          event.preventDefault();
          void handler(image).then((insert) => {
            if (insert === null || viewRef.current !== view) return;
            view.dispatch(view.state.replaceSelection(insert), {
              userEvent: "input.paste",
            });
          });
          return true;
        },
      }),
    [],
  );
  const onCursorChangeRef = useRef(onCursorChange);
  useEffect(() => {
    onCursorChangeRef.current = onCursorChange;
  }, [onCursorChange]);
  const spellcheckRef = useRef(spellcheck);
  const fontSizeRef = useRef(fontSize);
  useEffect(() => {
    spellcheckRef.current = spellcheck;
    fontSizeRef.current = fontSize;
  }, [spellcheck, fontSize]);
  const applyPreferences = useCallback(
    (view: EditorView) =>
      applyPreferencesWith(view, spellcheckRef.current, fontSizeRef.current),
    [],
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onActiveFormatsChangeRef = useRef(onActiveFormatsChange);
  const onDataActionResultRef = useRef(onDataActionResult);
  const searchQueryRef = useRef(searchQuery);
  const onSearchResultChangeRef = useRef(onSearchResultChange);
  const onScrollRef = useRef(onScroll);
  const lastActiveKeyRef = useRef<string | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onActiveFormatsChangeRef.current = onActiveFormatsChange;
  }, [onActiveFormatsChange]);

  useEffect(() => {
    onDataActionResultRef.current = onDataActionResult;
  }, [onDataActionResult]);

  const searchOptionsRef = useRef(searchOptions);
  useEffect(() => {
    searchQueryRef.current = searchQuery;
    searchOptionsRef.current = searchOptions;
  }, [searchQuery, searchOptions]);

  useEffect(() => {
    onSearchResultChangeRef.current = onSearchResultChange;
  }, [onSearchResultChange]);

  useEffect(() => {
    onScrollRef.current = onScroll;
  }, [onScroll]);

  // Recompute which toggle actions are active at the selection and notify the
  // toolbar, deduped so we don't re-render it on every keystroke that doesn't
  // change the active set. Markdown-only: the format toolbar is hidden for
  // data documents, and the toggle detection walks a markdown syntax tree.
  const emitActiveFormats = useCallback((state: EditorState) => {
    const cb = onActiveFormatsChangeRef.current;
    if (!cb) return;
    const active =
      stateLanguage(state) === "markdown" ? getActiveFormatActions(state) : [];
    const key = active.join("|");
    if (key === lastActiveKeyRef.current) return;
    lastActiveKeyRef.current = key;
    cb(active);
  }, []);

  const emitCursor = useCallback((state: EditorState) => {
    const cb = onCursorChangeRef.current;
    if (!cb) return;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    let selected = 0;
    for (const range of state.selection.ranges) selected += range.to - range.from;
    cb({ line: line.number, column: head - line.from + 1, selected });
  }, []);

  const dispatchDataAction = useCallback(
    (view: EditorView, action: DataAction) => {
      const lang = stateLanguage(view.state);
      if (!isDataLanguage(lang)) return;
      // Always report — null on success clears a previously shown banner.
      onDataActionResultRef.current?.(runDataAction(view, lang, action));
    },
    [],
  );

  // Format wins over any default binding for the same chord. Shared by the
  // data languages — dispatchDataAction routes on the state's own language.
  const formatKeymap = useMemo(
    () =>
      Prec.high(
        keymap.of([
          {
            key: "Shift-Alt-f",
            run: (view: EditorView) => {
              dispatchDataAction(view, "format");
              return true;
            },
          },
        ]),
      ),
    [dispatchDataAction],
  );

  // The extensions that differ between languages, swapped via perLanguageConf.
  const languageExtensions = useCallback(
    (lang: DocumentLanguage) => {
      if (lang === "json") {
        return [
          formatKeymap,
          keymap.of([...foldKeymap]),
          jsonTypingExtensions(),
          json(),
          jsonLinter,
          syntaxHighlighting(jsonHighlightStyle),
          foldGutter(),
        ];
      }
      if (lang === "yaml") {
        return [
          formatKeymap,
          keymap.of([...foldKeymap]),
          yamlTypingExtensions(),
          yaml(),
          yamlLinter,
          syntaxHighlighting(yamlHighlightStyle),
          foldGutter(),
        ];
      }
      if (lang === "xml") {
        return [
          formatKeymap,
          keymap.of([...foldKeymap]),
          xmlTypingExtensions(),
          xml(),
          xmlLinter,
          syntaxHighlighting(xmlHighlightStyle),
          foldGutter(),
        ];
      }
      return [
        // Formatting shortcuts (Mod-b, Mod-i, …) take precedence so
        // they win over any default binding for the same chord.
        Prec.high(keymap.of([...markdownFormattingKeymap])),
        keymap.of(closeBracketsKeymap),
        // GFM base so ~~strikethrough~~ parses as a real
        // `Strikethrough` node — toolbar toggle detection reads the
        // parsed tree. Fenced code is parsed in its own language, loaded
        // on first use.
        markdown({ base: markdownLanguage, codeLanguages }),
        markdownBrackets,
        closeBrackets(),
        pasteLinkOverSelection,
        pasteImage,
        syntaxHighlighting(markdownHighlightStyle),
      ];
    },
    [formatKeymap, pasteImage],
  );

  // Build a fresh EditorState for a document. Used on mount and whenever the
  // active document is swapped from outside (via the `value` prop) or its
  // language changes. Because the single EditorView is persistent (kept
  // mounted across view-mode switches so selection/cursor/history survive),
  // swapping documents MUST replace the whole state — a plain change
  // transaction would leave the previous document's undo history live, so one
  // undo could pull another file's content into this buffer.
  const buildState = useCallback(
    (doc: string, lang: DocumentLanguage): EditorState =>
      EditorState.create({
        doc,
        extensions: [
          history(),
          // Tab indents (a nested list item, a code line) rather than leaving
          // the editor; Escape then Tab still moves focus on, as CodeMirror
          // documents for keyboard users.
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          documentSearchExtension,
          // Shared by every language; listed before perLanguageConf so the
          // number gutter stays left of the data languages' fold gutter.
          lineNumbers(),
          perLanguageConf.of(languageExtensions(lang)),
          preferenceConf.of(
            preferenceExtensions(lang, spellcheckRef.current, fontSizeRef.current),
          ),
          EditorView.lineWrapping,
          editorTheme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
            if (update.docChanged || update.selectionSet) {
              emitCursor(update.state);
              emitActiveFormats(update.state);
              onSearchResultChangeRef.current?.(
                getDocumentSearchStatus(update.state),
              );
            }
          }),
        ],
      }),
    [emitActiveFormats, emitCursor, languageExtensions],
  );

  useImperativeHandle(
    ref,
    () => ({
      getState: () => viewRef.current!.state,
      setState: (state) => {
        viewRef.current!.setState(state);
        emitCursor(viewRef.current!.state);
        // The snapshot may predate a preference change.
        applyPreferences(viewRef.current!);
        emitActiveFormats(viewRef.current!.state);
      },
      getScrollSnapshot: () => viewRef.current!.scrollSnapshot(),
      applyScrollSnapshot: (effect) =>
        viewRef.current!.dispatch({ effects: effect }),
      format: (action) => {
        const view = viewRef.current;
        if (!view) return;
        // The command dispatches synchronously, so the updateListener below has
        // already emitted the new active formats by the time this returns.
        runFormatAction(action, view);
        // A toolbar click moves focus to the button; return it to the document.
        view.focus();
      },
      runDataAction: (action) => {
        const view = viewRef.current;
        if (!view) return;
        dispatchDataAction(view, action);
        // A toolbar click moves focus to the button; return it to the document.
        view.focus();
      },
      search: (query, fromLine, options) => {
        const view = viewRef.current;
        if (!view) return { current: 0, total: 0 };
        if (options) searchOptionsRef.current = options;
        if (fromLine !== undefined) {
          const { doc } = view.state;
          const line = Math.min(doc.lines, Math.max(1, Math.floor(fromLine)));
          view.dispatch({ selection: { anchor: doc.line(line).from } });
        }
        return setDocumentSearch(view, query, true, searchOptionsRef.current);
      },
      replace: (replacement) => {
        const view = viewRef.current;
        return view ? replaceDocumentMatch(view, replacement) : { current: 0, total: 0 };
      },
      replaceAll: (replacement) => {
        const view = viewRef.current;
        return view ? replaceAllDocumentMatches(view, replacement) : 0;
      },
      findNext: () => {
        const view = viewRef.current;
        return view
          ? moveDocumentSearch(view, "next")
          : { current: 0, total: 0 };
      },
      findPrevious: () => {
        const view = viewRef.current;
        return view
          ? moveDocumentSearch(view, "previous")
          : { current: 0, total: 0 };
      },
      clearSearch: () => {
        const view = viewRef.current;
        if (view) clearDocumentSearch(view);
      },
      getSearchLine: () => {
        const view = viewRef.current;
        if (!view) return null;
        if (getDocumentSearchStatus(view.state).current === 0) {
          return view.state.doc.lineAt(
            view.lineBlockAtHeight(
              view.scrollDOM.getBoundingClientRect().top - view.documentTop,
            ).from,
          ).number;
        }
        return view.state.doc.lineAt(view.state.selection.main.from).number;
      },
      getSelectedText: () => {
        const view = viewRef.current;
        if (!view) return "";
        const { from, to } = view.state.selection.main;
        return view.state.sliceDoc(from, to);
      },
      focus: () => viewRef.current?.focus(),
      revealLine: (lineNumber, align = "center") => {
        const view = viewRef.current;
        if (!view) return;
        const line = view.state.doc.line(
          Math.min(view.state.doc.lines, Math.max(1, lineNumber)),
        );
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: align }),
        });
        view.focus();
      },
      getScrollTop: () => viewRef.current?.scrollDOM.scrollTop ?? 0,
      // CodeMirror measures block geometry relative to the document's top,
      // which moves as the scroller scrolls. `documentTop` is that origin in
      // viewport coordinates, so subtracting it from the scroller's top edge
      // gives the document height currently at the top of the viewport —
      // padding-independent in both directions.
      getSyncLine: () => {
        const view = viewRef.current;
        if (!view) return null;
        const height =
          view.scrollDOM.getBoundingClientRect().top - view.documentTop;
        const block = view.lineBlockAtHeight(height);
        const line = view.state.doc.lineAt(block.from).number;
        // Fraction into a (possibly wrapped, multi-row) line, so scrolling
        // through one long paragraph moves the preview smoothly rather than in
        // one jump at the paragraph boundary.
        const within =
          block.height > 0 ? clamp01((height - block.top) / block.height) : 0;
        return line + within;
      },
      scrollToSyncLine: (line) => {
        const view = viewRef.current;
        if (!view) return;
        const doc = view.state.doc;
        const number = Math.min(doc.lines, Math.max(1, Math.floor(line)));
        const within = clamp01(line - number);
        const block = view.lineBlockAt(doc.line(number).from);
        const target = block.top + within * block.height;
        const current =
          view.scrollDOM.getBoundingClientRect().top - view.documentTop;
        // Scrolling by d moves documentTop by -d, so the delta lands the target
        // height exactly at the top edge.
        view.scrollDOM.scrollTop += target - current;
      },
      goTo: (lineNumber, column) => {
        const view = viewRef.current;
        if (!view) return;
        const { doc } = view.state;
        const line = doc.line(Math.min(doc.lines, Math.max(1, lineNumber)));
        const pos = line.from + Math.min(line.length, Math.max(0, column - 1));
        view.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: "center" }),
        });
        view.focus();
      },
      runEdit: (command) => {
        const view = viewRef.current;
        if (!view) return;
        ({ undo, redo, selectAll })[command](view);
        view.focus();
      },
      insertText: (text) => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch(view.state.replaceSelection(text), {
          userEvent: "input.drop",
          scrollIntoView: true,
        });
        view.focus();
      },
      toggleTask: (lineNumber) => {
        const view = viewRef.current;
        if (!view || lineNumber < 1 || lineNumber > view.state.doc.lines) return;
        const line = view.state.doc.line(lineNumber);
        const next = toggleTaskInLine(line.text);
        if (next === null) return;
        // A single-character change, so undo restores exactly the old mark.
        let at = 0;
        while (line.text[at] === next[at]) at++;
        view.dispatch({
          changes: { from: line.from + at, to: line.from + at + 1, insert: next[at] },
          userEvent: "input.toggleTask",
        });
      },
    }),
    [emitActiveFormats, emitCursor, dispatchDataAction, applyPreferences],
  );

  useEffect(() => {
    if (!containerRef.current) return;

    const view = new EditorView({
      state: buildState(value, language),
      parent: containerRef.current,
    });
    viewRef.current = view;
    emitActiveFormats(view.state);
    emitCursor(view.state);

    // `scroll` does not bubble, so it is listened for on CodeMirror's own
    // scroller rather than routed through the view's dom event handlers.
    const notifyScroll = () => onScrollRef.current?.();
    view.scrollDOM.addEventListener("scroll", notifyScroll, { passive: true });

    return () => {
      view.scrollDOM.removeEventListener("scroll", notifyScroll);
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; subsequent value syncs handled by the next effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // An external `value` that differs from the view means the active document
  // was swapped (or reloaded from disk). Replace the whole state so undo
  // history and cursor reset with the new document rather than bleeding
  // across files. A language mismatch alone means the user toggled the
  // language of the document they are editing — reconfigure the compartment
  // in place so undo history, selection, and scroll survive. (Snapshot
  // restores via setState land before this effect runs and already match
  // both doc and language, so they trigger neither branch.) Typing never
  // reaches here — onChange keeps `value` equal to the view's own doc.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (view.state.doc.toString() !== value) {
      view.setState(buildState(value, language));
      emitActiveFormats(view.state);
      emitCursor(view.state);
      if (searchQueryRef.current) {
        onSearchResultChangeRef.current?.(
          setDocumentSearch(
            view,
            searchQueryRef.current,
            true,
            searchOptionsRef.current,
          ),
        );
      }
    } else if (stateLanguage(view.state) !== language) {
      view.dispatch({
        effects: [
          perLanguageConf.reconfigure(languageExtensions(language)),
          preferenceConf.reconfigure(
            preferenceExtensions(language, spellcheckRef.current, fontSizeRef.current),
          ),
        ],
      });
      // The reconfigure transaction changes neither doc nor selection, so the
      // update listener won't re-emit; do it here (markdown -> [] and back).
      emitActiveFormats(view.state);
    }
  }, [value, language, buildState, languageExtensions, emitActiveFormats, emitCursor]);

  useEffect(() => {
    const view = viewRef.current;
    if (view) applyPreferences(view);
  }, [spellcheck, fontSize, applyPreferences]);

  return <div ref={containerRef} className="h-full w-full" />;
});

Editor.displayName = "Editor";

export default Editor;
