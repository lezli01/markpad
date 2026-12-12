// Finding text in the rendered preview.
//
// Matches are DOM ranges painted with the CSS Custom Highlight API, so the
// preview's HTML is never touched: React owns it, and diagrams are drawn into
// it. A webview without that API still counts and scrolls to matches; it just
// does not tint them.

import {
  DIAGRAM_CLASS,
  DIAGRAM_SOURCE_CLASS,
  DIAGRAM_VIEW_CLASS,
} from "./diagramMount";

const HIGHLIGHT = "markpad-search";
const CURRENT_HIGHLIGHT = "markpad-search-current";

// Elements whose text flows on from the text around them. Everything else
// starts a new run, so a match never spans two paragraphs or table cells.
const INLINE_TAGS = new Set(
  (
    "a abbr b bdi bdo big cite code del dfn em font i ins kbd label mark q s " +
    "samp small span strike strong sub sup time tt u var wbr"
  ).split(" "),
);

const SKIPPED = [
  `.${DIAGRAM_VIEW_CLASS}`,
  `.${DIAGRAM_CLASS}:not([data-diagram-state="error"]) > .${DIAGRAM_SOURCE_CLASS}`,
  "button, select, textarea, svg, style, script, [hidden]",
].join(", ");

/** Text nodes that read as one continuous piece of text. */
type Run = { nodes: Text[]; preformatted: boolean };

function collectRuns(container: HTMLElement): Run[] {
  const runs: Run[] = [];
  let run: Run | null = null;

  function visit(parent: Node, preformatted: boolean) {
    for (const child of parent.childNodes) {
      if (child instanceof Text) {
        if (run === null) {
          run = { nodes: [], preformatted };
          runs.push(run);
        }
        run.nodes.push(child);
      } else if (child instanceof Element) {
        const inline = INLINE_TAGS.has(child.localName);
        if (!inline) run = null;
        if (!child.matches(SKIPPED)) {
          visit(child, preformatted || child.localName === "pre");
        }
        if (!inline) run = null;
      }
    }
  }

  visit(container, false);
  return runs;
}

function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

/**
 * A literal, case-insensitive pattern for text as the reader sees it: a line
 * break inside a paragraph displays as a space, and the typographer curls
 * quotes the user will type straight.
 */
function patternFor(query: string, preformatted: boolean): RegExp {
  let source = escapeRegExp(query)
    .replace(/['‘’]/g, "['‘’]")
    .replace(/["“”]/g, '["“”]');
  if (!preformatted) source = source.replace(/\s+/g, "\\s+");
  return new RegExp(source, "giu");
}

/** Every match for `query` in the visible text of `container`, in order. */
export function findPreviewMatches(
  container: HTMLElement,
  query: string,
): Range[] {
  if (query === "") return [];
  const proseTest = patternFor(query, false);
  const codeTest = patternFor(query, true);
  const matches: Range[] = [];

  for (const { nodes, preformatted } of collectRuns(container)) {
    const text = nodes.map((node) => node.data).join("");
    // The line breaks between blocks are text nodes too, but never displayed.
    if (text.trim() === "") continue;

    // Matches come in order, so one pass over the nodes places them all.
    let index = 0;
    let nodeStart = 0;
    for (const match of text.matchAll(preformatted ? codeTest : proseTest)) {
      const from = match.index;
      const to = from + match[0].length;
      while (from >= nodeStart + nodes[index].length) {
        nodeStart += nodes[index].length;
        index += 1;
      }
      const range = document.createRange();
      range.setStart(nodes[index], from - nodeStart);
      while (to > nodeStart + nodes[index].length) {
        nodeStart += nodes[index].length;
        index += 1;
      }
      range.setEnd(nodes[index], to - nodeStart);
      matches.push(range);
    }
  }
  return matches;
}

/** Tint `matches`, the one at `current` more strongly; -1 for none. */
export function paintPreviewMatches(
  matches: readonly Range[],
  current: number,
): void {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  const all = new Highlight();
  const selected = new Highlight();
  matches.forEach((range, index) =>
    (index === current ? selected : all).add(range),
  );
  CSS.highlights.set(HIGHLIGHT, all);
  CSS.highlights.set(CURRENT_HIGHLIGHT, selected);
}
