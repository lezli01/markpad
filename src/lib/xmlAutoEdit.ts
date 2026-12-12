// Typing comforts for XML documents. Closing tags come from lang-xml itself and
// Enter's indentation from its grammar; this module adds what they leave out:
// quote pairing confined to tags, the open line between two tags, and
// format-on-paste.

import { EditorState, Prec, type Extension } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { getIndentUnit, indentOnInput, syntaxTree } from "@codemirror/language";
import { wholeBufferPaste } from "./dataActions";
import { applyXmlTextAction } from "./xmlActions";

/** Whether `pos` is inside a tag, where a quote opens an attribute value. */
function isInTag(state: EditorState, pos: number): boolean {
  for (
    let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(
      state,
    ).resolveInner(pos, -1);
    node;
    node = node.parent
  ) {
    if (node.name === "OpenTag" || node.name === "SelfClosingTag") {
      // Right behind the final `>` still resolves to the tag.
      return pos < node.to || node.lastChild?.type.name.endsWith("Tag") !== true;
    }
    if (node.name === "Element") return false;
  }
  return false;
}

// In running text a quote or a bracket is just a character, so only tags pair.
const quotePairs = EditorState.languageData.of((state, pos) => [
  { closeBrackets: { brackets: isInTag(state, pos) ? ['"', "'"] : [] } },
]);

/**
 * Enter between an opening tag and its closing tag: open an indented line
 * between them. Returns false anywhere else, leaving Enter to CodeMirror.
 */
export function applyXmlEnter(view: EditorView): boolean {
  const { state } = view;
  const { ranges, main } = state.selection;
  if (ranges.length !== 1 || !main.empty || state.readOnly) return false;
  const before = syntaxTree(state).resolveInner(main.head, -1);
  const after = syntaxTree(state).resolveInner(main.head, 1);
  if (
    before.name !== "EndTag" ||
    before.parent?.name !== "OpenTag" ||
    after.name !== "StartCloseTag" ||
    before.to !== main.head ||
    after.from !== main.head
  ) {
    return false;
  }
  // The tag may have started on an earlier line; line up with that one.
  const tagLine = state.doc.lineAt(before.parent.from);
  const indent = /^[ \t]*/.exec(tagLine.text)?.[0] ?? "";
  const inner = indent + " ".repeat(getIndentUnit(state));
  view.dispatch({
    changes: { from: main.head, insert: `\n${inner}\n${indent}` },
    selection: { anchor: main.head + 1 + inner.length },
    userEvent: "input",
    scrollIntoView: true,
  });
  return true;
}

/** XML pasted as the whole document, formatted; null when it is not XML. */
export function formatPastedXml(clipboard: string): string | null {
  const result = applyXmlTextAction(clipboard, "format");
  return result.kind === "ok" ? result.text : null;
}

/**
 * Everything that makes typing XML comfortable, for the XML part of the
 * editor's language compartment.
 */
export function xmlTypingExtensions(): Extension {
  return [
    Prec.high(
      keymap.of([
        { key: "Enter", run: applyXmlEnter },
        // Backspace between an auto-inserted pair deletes both characters.
        ...closeBracketsKeymap,
      ]),
    ),
    quotePairs,
    closeBrackets(),
    wholeBufferPaste(formatPastedXml),
    // `</` re-indents its line, off lang-xml's language data.
    indentOnInput(),
  ];
}
