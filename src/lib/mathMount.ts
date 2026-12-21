// Draws the math placeholders markdown.ts leaves in the preview with KaTeX.
//
// KaTeX and its fonts are loaded only when a document actually contains math,
// like the diagram engines. Once loaded it renders synchronously, so after the
// first load every keystroke redraws math before the browser paints. Results
// are memoized, since most edits do not touch most formulas.

import { MATH_CLASS } from "./markdownExtensions";

type Katex = typeof import("katex").default;

let katex: Katex | null = null;
let loading: Promise<void> | null = null;
const cache = new Map<string, string>();
const CACHE_LIMIT = 1000;

function pending(container: ParentNode): HTMLElement[] {
  return [
    ...container.querySelectorAll<HTMLElement>(`.${MATH_CLASS}:not([data-math-drawn])`),
  ];
}

/**
 * Draw every formula in `container`. Returns false when KaTeX still has to
 * load first (call loadMath, then draw again).
 */
export function drawMath(container: ParentNode): boolean {
  const slots = pending(container);
  if (slots.length === 0) return true;
  if (katex === null) return false;
  for (const el of slots) {
    const source = el.textContent ?? "";
    const display = el.dataset.math === "display";
    const key = `${display ? "D" : "I"}${source}`;
    let html = cache.get(key);
    if (html === undefined) {
      // throwOnError off: a half-typed formula shows KaTeX's own error
      // rendering instead of breaking the preview. `trust` stays off, which is
      // what makes KaTeX safe for untrusted input.
      html = katex.renderToString(source, {
        displayMode: display,
        throwOnError: false,
        output: "htmlAndMathml",
      });
      if (cache.size >= CACHE_LIMIT) cache.clear();
      cache.set(key, html);
    }
    el.dataset.mathSource = source;
    el.dataset.mathDrawn = "";
    el.innerHTML = html;
  }
  return true;
}

export function loadMath(): Promise<void> {
  loading ??= Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css"),
  ]).then(([module]) => {
    katex = module.default;
  });
  return loading;
}
