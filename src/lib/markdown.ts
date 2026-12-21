import MarkdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/common";
import footnote from "markdown-it-footnote";
import deflist from "markdown-it-deflist";
import { full as emoji } from "markdown-it-emoji";
import { markpadExtensions } from "./markdownExtensions";
import { resolveDiagramFormat } from "./diagrams";
import {
  DIAGRAM_CLASS,
  DIAGRAM_SOURCE_CLASS,
  DIAGRAM_VIEW_CLASS,
} from "./diagramMount";

/**
 * Turn heading text into a slug `id`, GitHub-style: lowercase, drop everything
 * that is not a letter/number/space/hyphen, then collapse whitespace runs to
 * single hyphens. Unicode letters are kept (valid in HTML ids).
 *
 * Preview.tsx runs this SAME function over a clicked link's fragment, so a
 * hand-written anchor resolves to its heading regardless of punctuation or
 * smart-quote differences — `#q&a`, `#Q&A`, and a generated `#qa` all reach the
 * "Q&A" heading, and `#don't` reaches a "Don't" heading even though the
 * typographer curls the apostrophe in the rendered text. It stays encoding-free
 * (no `encodeURIComponent`) on purpose: markdown-it's link normalizer and the
 * browser percent-encode punctuation differently, so an encoded id and an
 * encoded href would not compare equal — normalizing both sides by stripping
 * punctuation instead makes them byte-identical.
 */
export function headingSlug(text: string): string {
  return String(text)
    .normalize("NFC") // unify decomposed vs precomposed accents (café)
    .trim()
    .toLowerCase()
    // Any Unicode dash → ASCII hyphen FIRST, so it survives as a separator:
    // typographer rewrites "--"/"---" in heading text to en/em dashes, which
    // would otherwise be stripped below and fuse the surrounding words.
    .replace(/\p{Pd}/gu, "-")
    .replace(/[^\p{L}\p{N} \t\r\n-]/gu, "") // keep letters, numbers, ws, hyphen
    .replace(/\s+/g, "-") // whitespace runs → single hyphen
    .replace(/-+/g, "-") // collapse hyphen runs
    .replace(/^-+|-+$/g, ""); // trim leading/trailing hyphens
}

// Highlighting every code block on every keystroke is wasted work for all but
// the block being typed in, so results are memoized by language and source.
const HIGHLIGHT_CACHE_LIMIT = 500;
const highlightCache = new Map<string, string>();

/**
 * Syntax-highlight a fenced block for the preview with highlight.js's common
 * language set. Returns "" for an unknown or missing language, which tells
 * markdown-it to escape the code itself.
 */
export function highlightCode(code: string, lang: string): string {
  const language = lang.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (language === "" || !hljs.getLanguage(language)) return "";
  const key = `${language}\u0000${code}`;
  const cached = highlightCache.get(key);
  if (cached !== undefined) return cached;
  let html: string;
  try {
    html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  } catch {
    return "";
  }
  if (highlightCache.size >= HIGHLIGHT_CACHE_LIMIT) highlightCache.clear();
  highlightCache.set(key, html);
  return html;
}

const md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: true,
  breaks: false,
  highlight: highlightCode,
});

// GitHub-flavoured extras: footnotes, definition lists, `:emoji:` shortcodes,
// plus markpad's own front matter, task list, alert and math rules.
md.use(footnote);
md.use(deflist);
md.use(emoji);
markpadExtensions(md, highlightCode);

// markdown-it 15 ships linkify-it v6, which turned fuzzy links OFF by default.
// Without this, `www.example.com` and bare domains like `example.com/docs` stop
// being links in the preview — they were linked before, and GitHub's renderer
// links them too, so keep the pre-15 behaviour. Scheme URLs, `<...>` autolinks
// and emails are unaffected either way; a TLD is still required, so `file.txt`
// and `3.50` are not linkified.
md.linkify.set({ fuzzyLink: true });

// Give every heading a slug `id` so in-document links (a table of contents such
// as `[Intro](#intro)`) have a target to scroll to. markdown-it-anchor
// de-duplicates repeated slugs (e.g. a second "Intro" becomes "intro-1").
md.use(anchor, { slugify: headingSlug });

/**
 * Stamp every rendered block with the 1-based source line it started on. These
 * are the anchors the split-view scroll sync interpolates between (see
 * scrollSync.ts): without them the preview can only be scrolled by pixel ratio,
 * which drifts wherever the two panes disagree about height.
 *
 * Block tokens carry `map` (a [startLine, endLine) pair); inline tokens and
 * closing tags do not get an attribute, and `hidden` tokens (the implicit
 * paragraphs of a tight list) render no tag to carry one. A raw `html_block`
 * also renders its content verbatim and silently drops the attribute — the
 * surrounding anchors keep the interpolation sane across that gap.
 */
md.core.ruler.push("source_line", (state) => {
  for (const token of state.tokens) {
    if (token.type === "inline" || token.hidden) continue;
    if (token.nesting < 0 || !token.map) continue;
    token.attrSet("data-source-line", String(token.map[0] + 1));
  }
});

/**
 * A fenced block in a diagram language becomes a placeholder that <Preview />
 * fills in asynchronously (see diagramMount.ts): drawing a diagram needs a real
 * DOM to measure text in, which this pure string pass does not have, and the
 * engines are megabytes that should not load until a document actually uses one.
 *
 * The source is emitted as the text of a `<pre>` inside the placeholder — not as
 * a data attribute — because DOMPurify strips any attribute whose value contains
 * `-->`, and that is the most common token in a mermaid diagram. Keeping it in
 * the DOM (rather than only in the markdown) is what lets the preview redraw a
 * diagram on a theme change without re-parsing the document.
 *
 * Anything that is not a diagram language falls through to markdown-it's own
 * fence rendering, so ordinary code blocks are untouched.
 */
const renderCodeFence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const format = resolveDiagramFormat(md.utils.unescapeAll(token.info));
  if (!format || !renderCodeFence) {
    return renderCodeFence?.(tokens, idx, options, env, self) ?? "";
  }
  // The source_line rule above put the anchor on the token; carry it onto the
  // placeholder so split-view scroll sync still has a landmark here.
  const line = token.attrGet("data-source-line");
  const lineAttr =
    line === null ? "" : ` data-source-line="${md.utils.escapeHtml(String(line))}"`;
  return (
    `<div class="${DIAGRAM_CLASS}" data-diagram-format="${format}"` +
    ` data-diagram-state="pending"${lineAttr}>` +
    `<div class="${DIAGRAM_VIEW_CLASS}"></div>` +
    `<pre class="${DIAGRAM_SOURCE_CLASS}"><code>` +
    md.utils.escapeHtml(token.content) +
    `</code></pre></div>\n`
  );
};

export type RenderOptions = {
  /**
   * Rewrite an image's `src` (a relative path has to become a URL the webview
   * can load, and a remote one may be blocked). Return null to drop the
   * source. Called for markdown images and raw `<img>` tags alike.
   */
  resolveImageSrc?: (src: string) => string | null;
};

// DOMPurify hooks are global, so the resolver for the render in progress is
// parked here for the duration of one sanitize call.
let activeImageResolver: RenderOptions["resolveImageSrc"] | null = null;

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (activeImageResolver == null || node.nodeName !== "IMG") return;
  const element = node as Element;
  const src = element.getAttribute("src");
  if (src === null) return;
  const resolved = activeImageResolver(src);
  if (resolved === null) {
    element.removeAttribute("src");
    element.setAttribute("data-blocked-src", src);
  } else if (resolved !== src) {
    element.setAttribute("src", resolved);
  }
  // A srcset would bypass the resolver; the plain src is enough for a preview.
  element.removeAttribute("srcset");
});

export function renderMarkdown(
  source: string,
  options: RenderOptions = {},
): string {
  // Keep the heading `id`s markdown-it-anchor adds; DOMPurify allows `id` by
  // default, but be explicit so a future config change can't silently break
  // anchor navigation. `data-source-line` rides on DOMPurify's ALLOW_DATA_ATTR
  // (on by default) and is listed for the same reason, as are the diagram
  // placeholder's attributes.
  activeImageResolver = options.resolveImageSrc ?? null;
  try {
    return DOMPurify.sanitize(md.render(source), {
      ADD_ATTR: [
        "id",
        "data-source-line",
        "data-diagram-format",
        "data-diagram-state",
        "data-task-line",
        "data-math",
        "data-blocked-src",
      ],
    });
  } finally {
    activeImageResolver = null;
  }
}

export type Heading = {
  /** 1–6, from `#` to `######` (setext `===` is 1, `---` is 2). */
  level: number;
  /** The heading's plain text, as the preview shows it. */
  text: string;
  /** 1-based source line the heading starts on. */
  line: number;
};

type InlineToken = ReturnType<typeof md.parseInline>[number];

function plainText(children: InlineToken[] | null): string {
  let text = "";
  for (const child of children ?? []) {
    if (child.type === "text" || child.type === "code_inline") {
      text += child.content;
    } else if (child.type === "softbreak" || child.type === "hardbreak") {
      text += " ";
    } else if (child.type === "image") {
      text += plainText(child.children); // its alt text
    }
  }
  return text;
}

/**
 * Every heading in the document, in order, for the outline panel. Parsed with
 * the preview's own markdown-it instance, so it lists exactly the headings the
 * preview renders: a `#` inside a code block is not one, and setext headings
 * are.
 */
export function markdownHeadings(source: string): Heading[] {
  const tokens = md.parse(source, {});
  const headings: Heading[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== "heading_open" || !token.map) continue;
    const text = plainText(tokens[i + 1]?.children ?? null)
      .replace(/\s+/g, " ")
      .trim();
    if (text === "") continue;
    headings.push({
      level: Number(token.tag.slice(1)),
      text,
      line: token.map[0] + 1,
    });
  }
  return headings;
}
