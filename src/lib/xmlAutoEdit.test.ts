import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { xml } from "@codemirror/lang-xml";
import { pasteRewritten } from "./dataActions";
import { applyXmlEnter, formatPastedXml, xmlTypingExtensions } from "./xmlAutoEdit";

// The same harness as the YAML comforts: a real, headless view whose spec
// string carries the caret inline as `|`.
const views: EditorView[] = [];
// Before a view's first frame, when it would measure layout jsdom has none of.
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

function viewFrom(spec: string): EditorView {
  const caret = spec.indexOf("|");
  if (caret < 0) throw new Error(`no caret marker in: ${spec}`);
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc: spec.slice(0, caret) + spec.slice(caret + 1),
      selection: { anchor: caret },
      extensions: [xmlTypingExtensions(), xml(), history()],
    }),
    parent,
  });
  views.push(view);
  return view;
}

function mark(view: EditorView): string {
  const doc = view.state.doc.toString();
  const { head } = view.state.selection.main;
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

/** Type text one character at a time, the way the DOM input path does. */
function type(view: EditorView, text: string): void {
  for (const char of text) {
    const { from, to } = view.state.selection.main;
    const insert = () =>
      view.state.update({
        changes: { from, to, insert: char },
        selection: { anchor: from + 1 },
        userEvent: "input.type",
      });
    const handled = view.state
      .facet(EditorView.inputHandler)
      .some((handler) => handler(view, from, to, char, insert));
    if (!handled) view.dispatch(insert());
  }
}

function typed(spec: string, text: string): string {
  const view = viewFrom(spec);
  type(view, text);
  return mark(view);
}

describe("closing tags", () => {
  it("adds the closing tag on >, undoable on its own", () => {
    const view = viewFrom("|");
    type(view, "<note>");
    expect(mark(view)).toBe("<note>|</note>");
    undo(view);
    expect(view.state.doc.toString()).toBe("<note>");
  });

  it("completes the open element on </", () => {
    expect(typed("<a><b>x|</a>", "</")).toBe("<a><b>x</b>|</a>");
  });

  it("adds nothing to a self-closing tag", () => {
    expect(typed("<a>|</a>", "<b/>")).toBe("<a><b/>|</a>");
  });
});

describe("quotes", () => {
  it("pair inside a tag, and the closer is typed over", () => {
    expect(typed("<a x=|></a>", '"')).toBe('<a x="|"></a>');
    expect(typed("<a x=|/>", "'1'")).toBe("<a x='1'|/>");
    expect(typed("|", '<a x="1">')).toBe('<a x="1">|</a>');
  });

  it("stay single in text", () => {
    expect(typed("<a>|</a>", '"')).toBe('<a>"|</a>');
    expect(typed("<a>say |</a>", "('")).toBe("<a>say ('|</a>");
    expect(typed("<a><b/>|</a>", '"')).toBe('<a><b/>"|</a>');
  });

  it("are both removed by Backspace between them", () => {
    const view = viewFrom('<a x="|"></a>');
    runScopeHandlers(
      view,
      new KeyboardEvent("keydown", { key: "Backspace" }),
      "editor",
    );
    expect(mark(view)).toBe("<a x=|></a>");
  });
});

describe("applyXmlEnter", () => {
  it("opens an indented line between two tags", () => {
    const view = viewFrom('<a>\n  <b x="1">|</b>\n</a>');
    expect(applyXmlEnter(view)).toBe(true);
    expect(mark(view)).toBe('<a>\n  <b x="1">\n    |\n  </b>\n</a>');
  });

  it("leaves every other Enter to the editor", () => {
    for (const spec of ["<a>x|</a>", "<a/>|", "<a |></a>", "<a></a>|", "|"]) {
      expect(applyXmlEnter(viewFrom(spec))).toBe(false);
    }
  });
});

describe("paste", () => {
  it("formats XML pasted into an empty buffer, in a step of its own", () => {
    const view = viewFrom("|");
    const clipboard = "<a><b/></a>";
    expect(pasteRewritten(view, 0, 0, clipboard, formatPastedXml)).toBe(true);
    expect(view.state.doc.toString()).toBe("<a>\n  <b/>\n</a>");
    undo(view);
    expect(view.state.doc.toString()).toBe(clipboard);
    undo(view);
    expect(view.state.doc.toString()).toBe("");
  });

  it("leaves other pastes alone", () => {
    expect(pasteRewritten(viewFrom("|"), 0, 0, "<a>", formatPastedXml)).toBe(false);
    expect(pasteRewritten(viewFrom("<a>|</a>"), 3, 3, "<b/>", formatPastedXml)).toBe(false);
  });
});
