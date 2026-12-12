// Copy buttons for the blocks of code in the preview.
//
// The preview's HTML comes out of markdown.ts as a string, so the buttons are
// added to the live DOM afterwards, the same way diagrams are drawn. <Preview />
// handles their clicks through its own delegated listener.

import { DIAGRAM_CLASS, DIAGRAM_SOURCE_CLASS } from "./diagramMount";

/** Class on the wrapper a button is positioned against. */
export const CODE_BLOCK_CLASS = "markpad-code";
/** Class on the button itself. */
export const COPY_BUTTON_CLASS = "markpad-copy";

export type CopyState = "idle" | "copied" | "failed";

const LABELS: Record<CopyState, string> = {
  idle: "Copy code",
  copied: "Copied",
  failed: "Copy failed",
};

const ICONS: Record<CopyState, string> = {
  idle: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>',
  copied: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  failed: '<path d="m6 6 12 12M18 6 6 18"/>',
};

export function setCopyState(button: HTMLElement, state: CopyState): void {
  button.dataset.copyState = state;
  button.title = LABELS[state];
  button.setAttribute("aria-label", LABELS[state]);
  button.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    `${ICONS[state]}</svg>`;
}

function addButton(host: HTMLElement): void {
  if (host.querySelector(`:scope > .${COPY_BUTTON_CLASS}`)) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = COPY_BUTTON_CLASS;
  setCopyState(button, "idle");
  host.append(button);
}

/**
 * Give every block of code and every diagram in `container` a copy button.
 * Idempotent, so it can run again over HTML it has already seen.
 *
 * A `<pre>` scrolls sideways and would carry a button placed inside it along,
 * so it gets a wrapper for the button to sit in. A diagram already has one.
 */
export function mountCopyButtons(container: ParentNode): void {
  for (const pre of container.querySelectorAll<HTMLElement>("pre")) {
    const parent = pre.parentElement;
    if (!parent) continue;
    if (pre.classList.contains(DIAGRAM_SOURCE_CLASS)) {
      if (parent.classList.contains(DIAGRAM_CLASS)) addButton(parent);
      continue;
    }
    if (parent.classList.contains(CODE_BLOCK_CLASS)) {
      addButton(parent);
      continue;
    }
    const wrapper = document.createElement("div");
    wrapper.className = CODE_BLOCK_CLASS;
    pre.replaceWith(wrapper);
    wrapper.append(pre);
    addButton(wrapper);
  }
}

/** The copy button a click landed on, if any. */
export function findCopyButton(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>(`.${COPY_BUTTON_CLASS}`)
    : null;
}

/**
 * The text a button copies: its block verbatim, less the final newline, so that
 * pasting a command into a terminal does not run it.
 */
export function copyTextFor(button: HTMLElement): string | null {
  const pre = button.parentElement?.querySelector("pre");
  if (!pre) return null;
  const copy = pre.cloneNode(true) as HTMLElement;
  // Only raw HTML blocks can hold these; textContent would drop the line break.
  for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
  return (copy.textContent ?? "").replace(/\r?\n$/, "");
}
