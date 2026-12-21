// Export a document's preview: as a standalone HTML file, to the clipboard as
// rich text, or to the printer (and so to PDF, from the print dialog).
//
// The document is rendered afresh rather than copied from the preview, so it
// works whatever the view mode and always comes out in the light theme, with
// every diagram and formula drawn and no app chrome (copy buttons, search
// highlights) in it.

import { renderMarkdown } from "./markdown";
import { findDiagramSlots, paintDiagram } from "./diagramMount";
import { renderDiagram } from "./diagramRenderer";
import { drawMath, loadMath } from "./mathMount";
import { MATH_CLASS } from "./markdownExtensions";
import { resolveImageSrc } from "./previewImages";
import { dirname, relativeTo } from "./paths";

export type ExportTarget = {
  /** Where the source document lives, to resolve its relative images. */
  documentPath: string | null;
  /**
   * Turn a local image path into the `src` the output uses. The default keeps
   * a `file://` URL, which a browser opening the exported file can load.
   */
  imageSrc?: (absolutePath: string) => string;
  allowRemoteImages: boolean;
};

function fileUrl(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const prefixed = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://${encodeURI(prefixed).replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
}

/** The document as HTML, with diagrams and math drawn, ready to serialize. */
export async function renderForExport(
  markdown: string,
  { documentPath, imageSrc = fileUrl, allowRemoteImages }: ExportTarget,
): Promise<HTMLElement> {
  const html = renderMarkdown(markdown, {
    resolveImageSrc: (src) =>
      resolveImageSrc(src, documentPath, {
        allowRemote: allowRemoteImages,
        toFileUrl: imageSrc,
      }),
  });
  const root = document.createElement("article");
  root.className = "markpad-preview";
  root.innerHTML = html;

  await Promise.all(
    findDiagramSlots(root, "light").map(async (slot) => {
      paintDiagram(slot, "light", await renderDiagram(slot.format, "light", slot.source));
    }),
  );

  if (root.querySelector(`.${MATH_CLASS}`) !== null) {
    try {
      await loadMath();
      drawMath(root);
      // Keep only the MathML, which browsers and word processors render on
      // their own; KaTeX's HTML version needs its stylesheet and fonts.
      root.querySelectorAll(".katex-html").forEach((el) => el.remove());
    } catch {
      // The TeX source stays in place.
    }
  }

  // Attributes only the live preview uses.
  for (const el of root.querySelectorAll("[data-source-line]")) {
    el.removeAttribute("data-source-line");
  }
  for (const el of root.querySelectorAll<HTMLInputElement>("input.markpad-task")) {
    el.disabled = true;
  }
  return root;
}

/** The app stylesheet rules the preview's content uses, in the light theme. */
export function previewStylesheet(): string {
  const rules: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let cssRules: CSSRuleList;
    try {
      cssRules = sheet.cssRules;
    } catch {
      continue; // cross-origin
    }
    for (const rule of Array.from(cssRules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const selector = rule.selectorText;
      if (selector === ":root") {
        rules.push(rule.cssText);
      } else if (/markpad-|hljs/.test(selector) && !/markpad-copy/.test(selector)) {
        rules.push(rule.cssText);
      }
    }
  }
  return rules.join("\n");
}

const PAGE_CSS = `
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height: 1.6;
}
.markpad-preview { max-width: 46rem; margin: 0 auto; padding: 2.5rem 1.5rem; }
.markpad-diagram-source { display: none; }
@media print { .markpad-preview { max-width: none; padding: 0; } }
`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A self-contained HTML page for the document. */
export async function exportHtmlDocument(
  markdown: string,
  title: string,
  target: ExportTarget & { exportPath: string },
): Promise<string> {
  // Images next to the source stay relative when the export sits beside it,
  // so the page and its images can be moved together.
  const exportDir = dirname(target.exportPath);
  const body = await renderForExport(markdown, {
    ...target,
    imageSrc: (absolute) => {
      const relative = relativeTo(`${exportDir}/index.html`, absolute);
      return relative !== null ? encodeURI(relative).replace(/#/g, "%23") : fileUrl(absolute);
    },
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="MarkPad">
<title>${escapeHtml(title)}</title>
<style>
${previewStylesheet()}
${PAGE_CSS}
</style>
</head>
<body>
${body.outerHTML}
</body>
</html>
`;
}

/** HTML for the clipboard: the content alone, styled by whatever it lands in. */
export async function clipboardHtml(
  markdown: string,
  target: ExportTarget,
): Promise<string> {
  const body = await renderForExport(markdown, target);
  body.querySelectorAll(".markpad-diagram-source").forEach((el) => el.remove());
  return body.innerHTML;
}

const PRINT_ROOT_ID = "markpad-print";

/**
 * Lay the document out for print: a print stylesheet hides the app and shows
 * this copy instead. Stays in place (hidden on screen) until the next print,
 * since the native print dialog returns before printing ends.
 */
export async function preparePrint(markdown: string, target: ExportTarget): Promise<void> {
  const body = await renderForExport(markdown, target);
  document.getElementById(PRINT_ROOT_ID)?.remove();
  const root = document.createElement("div");
  root.id = PRINT_ROOT_ID;
  root.appendChild(body);
  document.body.appendChild(root);
}

export function printFileName(name: string): string {
  return name.replace(/\.(md|markdown|mdown|mkd|txt)$/i, "") || "Untitled";
}
