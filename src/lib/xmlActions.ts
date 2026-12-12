// The `saxes` package boundary, and the text transformations behind the XML
// toolbar actions (format / minify). No other module imports `saxes`.
//
// The rewrites work on slices of the source rather than on a parsed-and-dumped
// tree: the only thing they ever change is whitespace between elements (and the
// indentation of a tag's own continuation lines), so comments, CDATA, entities,
// quoting and attribute layout come back out exactly as written.
//
// Everything here is a pure function of the buffer text, so it unit tests
// without a DOM; dataActions.ts is the CodeMirror adapter.

import type { Diagnostic } from "@codemirror/lint";
import { SaxesParser } from "saxes";

export type XmlTextAction = "format" | "minify";

export type XmlTextResult =
  | { kind: "ok"; text: string }
  | { kind: "error"; message: string };

const INDENT = 2;

// XML's own definition of whitespace. Not `\s`: a non-breaking space is content.
const BLANK = /^[ \t\r\n]*$/;

// --- Diagnostics ---

// An `&` that starts no entity or character reference. saxes would swallow the
// text after it looking for a `;` and then blame something else entirely.
// Comments, CDATA and processing instructions may hold one, so step over them.
const BARE_AMPERSAND =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|&(?!#\d+;|#x[\da-f]+;|[\p{L}_:][\p{L}\p{N}_:.·-]*;)/giu;

/**
 * Well-formedness errors for the editor's linter; there is no schema or DTD
 * validation. An empty buffer is a new draft, not a mistake.
 */
export function xmlDiagnostics(text: string): Diagnostic[] {
  if (BLANK.test(text)) return [];
  const found: Diagnostic[] = [];

  function report(from: number, to: number, message: string) {
    // Zero-width ranges draw nothing, so always cover at least one character.
    const start = Math.min(Math.max(0, from), text.length - 1);
    found.push({
      from: start,
      to: Math.min(Math.max(to, start + 1), text.length),
      severity: "error",
      message,
    });
  }

  const source = text.replace(BARE_AMPERSAND, (match, offset: number) => {
    if (match !== "&") return match;
    report(offset, offset + 1, "a literal & must be written as &amp;");
    return " "; // same length, so every later position still holds
  });

  const parser = new SaxesParser();
  const open: { name: string; from: number }[] = [];
  let lastClosed: { name: string; from: number } | undefined;
  let externalEntities = false;
  // Elements skipped over by the closing tag being read, held back until it is
  // known whether that tag matches anything.
  let skipped: { name: string; from: number }[] = [];
  let stopped = false;

  function reportSkipped() {
    for (const tag of skipped) reportUnclosed(tag);
    skipped = [];
  }
  function reportUnclosed(tag: { name: string; from: number }) {
    report(tag.from, tag.from + 1 + tag.name.length, `unclosed tag: ${tag.name}`);
  }

  parser.on("doctype", (doctype) => {
    // saxes does not read the DTD, so tell it which entities exist. Ones that
    // come from outside the file cannot be known, so those are not errors.
    for (const [, name] of doctype.matchAll(/<!ENTITY\s+([^\s%]+)\s/g)) {
      parser.ENTITIES[name] = "";
    }
    externalEntities =
      /\b(?:PUBLIC|SYSTEM)\b/.test(doctype.split("[")[0]) ||
      /%[^\s;]+;/.test(doctype);
  });
  parser.on("opentagstart", (tag) => {
    open.push({
      name: tag.name,
      from: source.lastIndexOf("<", parser.position - 1),
    });
  });
  parser.on("closetag", () => {
    lastClosed = open.pop();
  });
  parser.on("error", (error) => {
    if (stopped) return;
    const end = parser.position;
    const message = error.message.replace(/^\d+:\d+: /, "").replace(/\.$/, "");

    if (message === "unexpected close tag") {
      if (lastClosed) skipped.push(lastClosed);
      return;
    }
    if (message.startsWith("unmatched closing tag")) {
      // Nothing was skipped over after all. Everything after a stray closing
      // tag is out of step, so its errors would only be noise.
      skipped = [];
      stopped = true;
      report(source.lastIndexOf("<", end - 1), end, message);
      return;
    }
    if (message.startsWith("unclosed tag")) {
      const tag = open.pop();
      if (tag) reportUnclosed(tag);
      return;
    }
    if (message === "undefined entity") {
      if (externalEntities) return;
      const from = source.lastIndexOf("&", end - 1);
      report(from, end, `${message}: ${source.slice(from, end)}`);
      return;
    }
    if (message.startsWith("duplicate attribute")) {
      report(source.lastIndexOf("<", end - 1), end, message);
      return;
    }
    report(end - 1, end, message);
  });

  parser.write(source).close();
  reportSkipped();
  return found.sort((a, b) => a.from - b.from);
}

// --- Rewriting ---

// One piece of markup at a time, for text already known to be well formed. A tag
// may hold `>` inside a quoted value. A doctype is only recognized by its start
// here; doctypeEnd finds where it stops.
const MARKUP =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE|<[^"'>]*(?:(?:"[^"]*"|'[^']*')[^"'>]*)*>/g;

/**
 * Where the doctype starting at `from` ends. It may hold a bracketed subset of
 * further declarations, so this steps over it piece by piece; one pattern for
 * the whole thing would be open to exponential backtracking.
 */
function doctypeEnd(source: string, from: number): number {
  const piece = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|"[^"]*"|'[^']*'|[[\]>]/g;
  piece.lastIndex = from;
  let inSubset = false;
  for (let match = piece.exec(source); match; match = piece.exec(source)) {
    if (match[0] === "[") inSubset = true;
    else if (match[0] === "]") inSubset = false;
    else if (match[0] === ">" && !inSubset) return piece.lastIndex;
  }
  return source.length;
}

type XmlNode = {
  kind: "element" | "text" | "comment" | "other";
  from: number;
  to: number;
  /** Where an element's opening tag ends; `to` for anything else. */
  openTo: number;
  /** Where an element's closing tag starts; `to` for anything else. */
  closeFrom: number;
  children: XmlNode[];
};

function parseNodes(source: string): XmlNode[] {
  const root: XmlNode[] = [];
  const open: XmlNode[] = [];

  function add(kind: XmlNode["kind"], from: number, to: number): XmlNode {
    const node = { kind, from, to, openTo: to, closeFrom: to, children: [] };
    (open.length > 0 ? open[open.length - 1].children : root).push(node);
    return node;
  }

  let at = 0;
  const markup = new RegExp(MARKUP);
  for (let match = markup.exec(source); match; match = markup.exec(source)) {
    const from = match.index;
    if (match[0] === "<!DOCTYPE") markup.lastIndex = doctypeEnd(source, from);
    const to = markup.lastIndex;
    const raw = source.slice(from, to);
    if (from > at) add("text", at, from);
    at = to;
    if (raw.startsWith("<!--")) add("comment", from, to);
    else if (raw.startsWith("<![CDATA[")) add("text", from, to);
    else if (raw.startsWith("<?") || raw.startsWith("<!")) add("other", from, to);
    else if (raw.startsWith("</")) {
      const element = open.pop();
      if (element) {
        element.closeFrom = from;
        element.to = to;
      }
    } else {
      const element = add("element", from, to);
      if (!raw.endsWith("/>")) open.push(element);
    }
  }
  if (at < source.length) add("text", at, source.length);
  return root;
}

/**
 * Whether whitespace inside an element is only layout: it holds markup and no
 * text. `<text>` counts as text whatever it holds, because that is where SVG
 * shows the space between two `<tspan>`s and XSLT emits it.
 */
function isLayoutOnly(source: string, node: XmlNode): boolean {
  const tag = source.slice(node.from, node.openTo);
  if (/^<(?:[^\s:>]+:)?text[\s>]/.test(tag)) return false;
  if (/\sxml:space\s*=\s*["']preserve["']/.test(tag)) return false;
  return (
    node.children.some((child) => child.kind !== "text") &&
    node.children.every(
      (child) =>
        child.kind !== "text" || BLANK.test(source.slice(child.from, child.to)),
    )
  );
}

/** Columns a run of leading text takes up, counting a tab as one indent. */
function width(text: string): number {
  return text.replace(/\t/g, " ".repeat(INDENT)).length;
}

/**
 * An opening tag at its new indent. One split over several lines keeps its line
 * breaks, with the continuation lines moved along with the tag. Line breaks
 * inside a quoted value are part of the value and stay put.
 */
function moveTag(source: string, from: number, to: number, indent: number) {
  const tag = source.slice(from, to);
  if (!tag.includes("\n")) return tag;
  const lineStart = source.lastIndexOf("\n", from - 1) + 1;
  const shift =
    indent - width(from === 0 ? "" : source.slice(lineStart, from));
  return tag.replace(/"[^"]*"|'[^']*'|\n([ \t]*)/g, (match, space?: string) =>
    space === undefined
      ? match
      : "\n" + " ".repeat(Math.max(indent, width(space) + shift)),
  );
}

function formatNodes(source: string, nodes: XmlNode[], indent: number): string {
  let out = "";
  let gap = "";
  for (const node of nodes) {
    if (node.kind === "text") {
      gap = source.slice(node.from, node.to);
      continue;
    }
    const breaks = gap.split("\n").length - 1;
    if (out !== "" && node.kind === "comment" && gap !== "" && breaks === 0) {
      out += " "; // a remark about the element it trails
    } else {
      // Keep the blank line that separates two groups, but only one.
      if (out !== "") out += breaks > 1 ? "\n\n" : "\n";
      out += " ".repeat(indent);
    }
    out += formatNode(source, node, indent);
    gap = "";
  }
  return out;
}

function formatNode(source: string, node: XmlNode, indent: number): string {
  if (node.kind !== "element") return source.slice(node.from, node.to);
  const tag = moveTag(source, node.from, node.openTo, indent);
  if (!isLayoutOnly(source, node)) {
    return tag + source.slice(node.openTo, node.to);
  }
  return (
    `${tag}\n${formatNodes(source, node.children, indent + INDENT)}\n` +
    " ".repeat(indent) +
    source.slice(node.closeFrom, node.to)
  );
}

function minifyNodes(source: string, nodes: XmlNode[]): string {
  return nodes
    .filter((node) => node.kind !== "text")
    .map((node) =>
      node.kind === "element" && isLayoutOnly(source, node)
        ? source.slice(node.from, node.openTo) +
          minifyNodes(source, node.children) +
          source.slice(node.closeFrom, node.to)
        : source.slice(node.from, node.to),
    )
    .join("");
}

export function applyXmlTextAction(
  text: string,
  action: XmlTextAction,
): XmlTextResult {
  if (BLANK.test(text)) return { kind: "ok", text };
  const [error] = xmlDiagnostics(text);
  if (error) {
    return { kind: "error", message: `Not valid XML: ${error.message}` };
  }

  const mark = text.startsWith("﻿") ? "﻿" : "";
  const source = text.slice(mark.length).replace(/\r\n?/g, "\n");
  const nodes = parseNodes(source);
  if (action === "minify") {
    return { kind: "ok", text: mark + minifyNodes(source, nodes) };
  }
  const formatted = formatNodes(source, nodes, 0);
  return {
    kind: "ok",
    text: mark + formatted + (source.endsWith("\n") ? "\n" : ""),
  };
}
