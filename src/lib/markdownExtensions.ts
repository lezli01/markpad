// Small markdown-it extensions markpad writes itself rather than pulling in a
// plugin for each: YAML front matter, GitHub task lists and alerts, and the
// placeholders math is drawn into (see mathMount.ts). Each is a few dozen lines
// against markdown-it's public rule API.

import type {
  MarkdownIt,
  StateBlock,
  StateCore,
  StateInline,
  Token,
} from "markdown-it";

// --- Front matter -----------------------------------------------------------

/**
 * A `---` fenced YAML block at the very top of a document (Jekyll, Hugo, Astro
 * and most static-site generators use one) is metadata, not content. Without
 * this rule markdown-it reads it as a horizontal rule followed by a setext
 * heading, and the outline lists `title: …` as a section.
 */
function frontMatterRule(
  state: StateBlock,
  startLine: number,
  _endLine: number,
  silent: boolean,
): boolean {
  if (startLine !== 0 || state.blkIndent !== 0) return false;
  const lineText = (n: number) =>
    state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
  if (lineText(0).trimEnd() !== "---") return false;

  let close = -1;
  for (let n = 1; n < state.lineMax; n++) {
    const text = lineText(n).trimEnd();
    if (text === "---" || text === "...") {
      close = n;
      break;
    }
  }
  if (close < 0) return false;
  if (silent) return true;

  const token = state.push("front_matter", "pre", 0);
  token.block = true;
  token.map = [0, close + 1];
  token.content = state.src.slice(state.bMarks[1], state.bMarks[close]);
  state.line = close + 1;
  return true;
}

// --- Task lists -------------------------------------------------------------

const TASK_MARKER = /^\[([ xX])\][ \u00a0]/;

/** Class on a task's checkbox; carries the item's source line for toggling. */
export const TASK_CHECKBOX_CLASS = "markpad-task";

/**
 * `- [ ] todo` / `- [x] done` list items render as checkboxes, as on GitHub.
 * The checkbox records the 1-based source line of its item, which is what
 * toggling it rewrites (see toggleTaskInLine).
 */
function taskListRule(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== "inline") continue;
    if (tokens[i - 1].type !== "paragraph_open") continue;
    const item = tokens[i - 2];
    if (item.type !== "list_item_open" || !item.map) continue;
    const first = inline.children?.[0];
    if (!first || first.type !== "text") continue;
    const match = TASK_MARKER.exec(first.content);
    if (!match) continue;

    const checked = match[1] !== " ";
    first.content = first.content.slice(match[0].length);
    const box = new state.Token("html_inline", "", 0);
    box.content =
      `<input type="checkbox" class="${TASK_CHECKBOX_CLASS}"` +
      ` data-task-line="${item.map[0] + 1}"${checked ? " checked" : ""}> `;
    inline.children!.unshift(box);
    item.attrJoin("class", "task-list-item");

    // The list holding the item, for styling (no bullets).
    for (let j = i - 3; j >= 0; j--) {
      const t = tokens[j];
      if (
        (t.type === "bullet_list_open" || t.type === "ordered_list_open") &&
        t.level === item.level - 1
      ) {
        if (!String(t.attrGet("class") ?? "").includes("contains-task-list")) {
          t.attrJoin("class", "contains-task-list");
        }
        break;
      }
    }
  }
}

const TASK_LINE =
  /^((?:[ \t]*>)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+)\[([ xX])\]/;

/**
 * Flip the checkbox of the task item written on `line`, or return null when
 * the line is not one. Keeps everything else on the line exactly as written.
 */
export function toggleTaskInLine(line: string): string | null {
  const match = TASK_LINE.exec(line);
  if (!match) return null;
  const at = match[1].length + 1;
  const next = match[2] === " " ? "x" : " ";
  return line.slice(0, at) + next + line.slice(at + 1);
}

// --- Alerts -----------------------------------------------------------------

const ALERT_TYPES = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
} as const;

const ALERT_MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*$/i;

/**
 * GitHub's `> [!NOTE]` callouts: a blockquote whose first line is the marker
 * gets a type class and a title in place of the marker.
 */
function alertRule(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length - 2; i++) {
    const open = tokens[i];
    if (open.type !== "blockquote_open") continue;
    if (tokens[i + 1].type !== "paragraph_open") continue;
    const inline = tokens[i + 2];
    const children = inline.children ?? [];
    const first = children[0];
    if (!first || first.type !== "text") continue;
    const match = ALERT_MARKER.exec(first.content);
    if (!match) continue;
    const type = match[1].toLowerCase() as keyof typeof ALERT_TYPES;

    // Drop the marker and the line break after it.
    children.splice(0, children[1]?.type === "softbreak" ? 2 : 1);
    open.attrJoin("class", `markpad-alert markpad-alert-${type}`);
    const title = new state.Token("html_block", "", 0);
    title.content = `<p class="markpad-alert-title">${ALERT_TYPES[type]}</p>\n`;
    if (children.length === 0) {
      // The marker was the whole paragraph: replace it with the title.
      tokens.splice(i + 1, 3, title);
    } else {
      tokens.splice(i + 1, 0, title);
    }
  }
}

// --- Math -------------------------------------------------------------------

/** Class on a math placeholder; KaTeX is drawn into it later. */
export const MATH_CLASS = "markpad-math";

/**
 * Inline `$…$`, following Pandoc's rule so prices are left alone: the opening
 * `$` must be followed by a non-space, the closing one preceded by a non-space
 * and not followed by a digit. `\$` is a literal dollar.
 */
function inlineMathRule(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x24 /* $ */) return false;
  if (src.charCodeAt(start + 1) === 0x24) return false; // $$ is display math
  const after = src.charAt(start + 1);
  if (after === "" || /\s/.test(after)) return false;

  let end = start + 1;
  for (;;) {
    end = src.indexOf("$", end);
    if (end < 0) return false;
    if (src.charCodeAt(end - 1) === 0x5c /* \ */) {
      end++;
      continue;
    }
    break;
  }
  if (/\s/.test(src.charAt(end - 1))) return false;
  if (/\d/.test(src.charAt(end + 1))) return false;
  if (!silent) {
    const token = state.push("math_inline", "span", 0);
    token.content = src.slice(start + 1, end);
  }
  state.pos = end + 1;
  return true;
}

/** `$$` on its own line opens a display block, closed by the next `$$`. A
    one-line `$$ … $$` works too. */
function blockMathRule(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const first = state.src
    .slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine])
    .trim();
  if (!first.startsWith("$$")) return false;

  let content: string;
  let last = startLine;
  if (first.length > 4 && first.endsWith("$$")) {
    content = first.slice(2, -2);
  } else if (first === "$$") {
    let close = -1;
    for (let n = startLine + 1; n < endLine; n++) {
      const text = state.src
        .slice(state.bMarks[n] + state.tShift[n], state.eMarks[n])
        .trim();
      if (text === "$$") {
        close = n;
        break;
      }
    }
    if (close < 0) return false;
    content = state.getLines(startLine + 1, close, state.tShift[startLine], false);
    last = close;
  } else {
    return false;
  }
  if (silent) return true;

  const token = state.push("math_block", "div", 0);
  token.block = true;
  token.content = content.trim();
  token.map = [startLine, last + 1];
  state.line = last + 1;
  return true;
}

function renderAttrs(token: Token): string {
  return (token.attrs ?? [])
    .map(([name, value]) => ` ${name}="${escapeAttr(String(value))}"`)
    .join("");
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export function markpadExtensions(
  md: MarkdownIt,
  highlight: (code: string, lang: string) => string,
): void {
  md.block.ruler.before("table", "front_matter", frontMatterRule);
  md.block.ruler.before("fence", "math_block", blockMathRule, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
  md.inline.ruler.after("escape", "math_inline", inlineMathRule);
  md.core.ruler.after("inline", "task_lists", taskListRule);
  md.core.ruler.after("inline", "alerts", alertRule);

  const escape = md.utils.escapeHtml;
  md.renderer.rules.front_matter = (tokens, idx) => {
    const token = tokens[idx];
    const body = highlight(token.content, "yaml") || escape(token.content);
    return (
      `<pre class="markpad-frontmatter"${renderAttrs(token)}>` +
      `<code class="language-yaml">${body}</code></pre>\n`
    );
  };
  md.renderer.rules.math_inline = (tokens, idx) =>
    `<span class="${MATH_CLASS}" data-math="inline">${escape(tokens[idx].content)}</span>`;
  md.renderer.rules.math_block = (tokens, idx) =>
    `<div class="${MATH_CLASS}" data-math="display"${renderAttrs(tokens[idx])}>` +
    `${escape(tokens[idx].content)}</div>\n`;
}
