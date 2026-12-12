import { describe, it, expect } from "vitest";
import { renderMarkdown } from "./markdown";
import {
  COPY_BUTTON_CLASS,
  copyTextFor,
  findCopyButton,
  mountCopyButtons,
} from "./codeCopy";

function preview(markdown: string): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = renderMarkdown(markdown);
  mountCopyButtons(container);
  return container;
}

function buttons(container: HTMLElement): HTMLElement[] {
  return [
    ...container.querySelectorAll<HTMLElement>(`.${COPY_BUTTON_CLASS}`),
  ];
}

describe("mountCopyButtons", () => {
  it("covers fenced, indented and raw blocks but not inline code", () => {
    const container = preview(
      "Run `npm ci`.\n\n```sh\nnpm ci\n```\n\n    indented\n\n<pre>raw</pre>\n",
    );
    expect(buttons(container).map(copyTextFor)).toEqual([
      "npm ci",
      "indented",
      "raw",
    ]);
  });

  it("keeps the button outside the element that scrolls", () => {
    const [button] = buttons(preview("```\nx\n```\n"));
    expect(button.closest("pre")).toBeNull();
  });

  it("gives a diagram one button that copies its source", () => {
    const container = preview("```mermaid\nflowchart TB\n    A --> B\n```\n");
    expect(buttons(container).map(copyTextFor)).toEqual([
      "flowchart TB\n    A --> B",
    ]);
  });

  it("adds nothing the second time", () => {
    const container = preview("```\nx\n```\n\n```dot\ndigraph {}\n```\n");
    const before = container.innerHTML;
    mountCopyButtons(container);
    expect(container.innerHTML).toBe(before);
  });
});

describe("copyTextFor", () => {
  it("drops only the final newline and leaves prompts alone", () => {
    const [button] = buttons(preview("```sh\n\n  $ ls\n\n```\n"));
    expect(copyTextFor(button)).toBe("\n  $ ls\n");
  });

  it("keeps line breaks written as <br> in raw HTML", () => {
    const [button] = buttons(preview("<pre>a<br>b</pre>\n"));
    expect(copyTextFor(button)).toBe("a\nb");
  });
});

describe("findCopyButton", () => {
  it("resolves a click on the icon to its button", () => {
    const [button] = buttons(preview("```\nx\n```\n"));
    expect(findCopyButton(button.querySelector("svg"))).toBe(button);
    expect(findCopyButton(button.parentElement)).toBeNull();
  });
});
