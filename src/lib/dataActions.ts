// The CodeMirror adapter shared by the data languages: the fold commands, the
// whole-buffer rewrite that Format / Minify / Sort keys produce, and the rewrite
// of a whole-buffer paste. The transformations themselves are pure functions of
// the text — jsonActions.ts, yamlActions.ts and xmlActions.ts — so they stay
// unit testable without a DOM.

import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { foldAll, unfoldAll } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import type { DataLanguage } from "./documentLanguage";
import { applyJsonTextAction, type JsonTextAction } from "./jsonActions";
import { applyXmlTextAction, type XmlTextAction } from "./xmlActions";
import { applyYamlTextAction, type YamlTextAction } from "./yamlActions";

/** Language-agnostic: every data language folds its collections or elements. */
export type FoldAction = "collapseAll" | "expandAll";

/** Every action a data-language toolbar can raise. Which of them a given
    language offers is DataToolbar's list — YAML has no Minify, and XML no
    Sort keys. */
export type DataAction =
  | JsonTextAction
  | YamlTextAction
  | XmlTextAction
  | FoldAction;

/**
 * Replace the whole buffer, as one undo step of its own — never merged into the
 * preceding typing event, so a single Ctrl+Z reverts exactly the rewrite.
 */
export function rewriteDocument(view: EditorView, next: string): void {
  if (next === view.state.doc.toString()) return;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: next },
    annotations: isolateHistory.of("full"),
    // A whole-doc replace can't map the cursor meaningfully; clamping the old
    // offset at least keeps it in the neighborhood instead of jumping to the
    // top.
    selection: {
      anchor: Math.min(view.state.selection.main.head, next.length),
    },
    scrollIntoView: true,
  });
}

/**
 * Rewrite text pasted into an empty buffer, or over a fully selected one, with
 * `rewrite`. Returns false — leaving the paste to CodeMirror — for a paste into
 * an existing document, or when `rewrite` returns null for text it does not
 * recognize.
 */
export function pasteRewritten(
  view: EditorView,
  from: number,
  to: number,
  clipboard: string,
  rewrite: (clipboard: string) => string | null,
): boolean {
  if (clipboard.trim() === "") return false;
  const { doc } = view.state;
  const isWholeBuffer =
    (from === 0 && to === doc.length) || doc.toString().trim() === "";
  if (!isWholeBuffer) return false;
  const rewritten = rewrite(clipboard);
  if (rewritten === null) return false;

  const inserted = view.state.toText(clipboard);
  view.dispatch({
    changes: { from, to, insert: inserted },
    selection: { anchor: from + inserted.length },
    userEvent: "input.paste",
  });
  // A second transaction, isolated in the history by rewriteDocument: one undo
  // hands back the exact clipboard text, a second removes the paste.
  rewriteDocument(view, rewritten);
  return true;
}

/** pasteRewritten, wired to the paste event of a single-cursor editor. */
export function wholeBufferPaste(
  rewrite: (clipboard: string) => string | null,
): Extension {
  return EditorView.domEventHandlers({
    paste: (event, view) => {
      const { ranges, main } = view.state.selection;
      if (ranges.length !== 1) return false;
      const clipboard = event.clipboardData?.getData("text/plain") ?? "";
      if (!pasteRewritten(view, main.from, main.to, clipboard, rewrite)) {
        return false;
      }
      event.preventDefault();
      return true;
    },
  });
}

function applyTextAction(
  language: DataLanguage,
  text: string,
  action: Exclude<DataAction, FoldAction>,
) {
  if (language === "json") return applyJsonTextAction(text, action);
  if (language === "xml") {
    // Element order is content in XML, so there is nothing to sort.
    return action === "sortKeys"
      ? ({ kind: "ok", text } as const)
      : applyXmlTextAction(text, action);
  }
  // Minify has no YAML counterpart a user would want (flow style is not what
  // "minify" means to anyone editing YAML), so the toolbar does not offer it.
  return action === "minify"
    ? ({ kind: "ok", text } as const)
    : applyYamlTextAction(text, action);
}

/**
 * Run a data-language action on the view. Returns an error message when the
 * buffer does not parse (text actions only), null on success or no-op.
 */
export function runDataAction(
  view: EditorView,
  language: DataLanguage,
  action: DataAction,
): string | null {
  if (action === "collapseAll") {
    foldAll(view);
    return null;
  }
  if (action === "expandAll") {
    unfoldAll(view);
    return null;
  }
  const current = view.state.doc.toString();
  const result = applyTextAction(language, current, action);
  if (result.kind === "error") {
    return result.message;
  }
  rewriteDocument(view, result.text);
  return null;
}
