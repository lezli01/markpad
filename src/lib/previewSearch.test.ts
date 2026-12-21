import { describe, it, expect } from "vitest";
import { renderMarkdown } from "./markdown";
import { mountCopyButtons } from "./codeCopy";
import { findPreviewMatches } from "./previewSearch";

function preview(markdown: string): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = renderMarkdown(markdown);
  mountCopyButtons(container);
  return container;
}

function find(markdown: string, query: string): string[] {
  return findPreviewMatches(preview(markdown), query).map(String);
}

describe("findPreviewMatches", () => {
  it("ignores case and finds every match in order", () => {
    expect(find("Cat\n\n- cat\n- dog CAT\n", "cat")).toEqual([
      "Cat",
      "cat",
      "CAT",
    ]);
  });

  it("finds repeated matches inside one text node", () => {
    expect(find("a-a-a", "a")).toHaveLength(3);
  });

  it("matches across inline formatting but not the markup itself", () => {
    expect(find("some **bold** te*x*t", "bold text")).toEqual(["bold text"]);
    expect(find("some **bold** text", "**")).toEqual([]);
    expect(find("[label](https://example.com/hidden)", "hidden")).toEqual([]);
  });

  it("does not match across blocks or table cells", () => {
    expect(find("one\n\ntwo", "onetwo")).toEqual([]);
    expect(find("| a | b |\n| - | - |\n| c | d |\n", "cd")).toEqual([]);
  });

  it("treats a soft line break as the space it is shown as", () => {
    expect(find("one\ntwo", "one two")).toEqual(["one\ntwo"]);
    expect(find("```\none\ntwo\n```", "one two")).toEqual([]);
  });

  it("matches curly quotes typed straight", () => {
    expect(find('don\'t say "hi"', 'don\'t say "hi"')).toHaveLength(1);
  });

  it("takes the query literally", () => {
    expect(find("a.b axb (c) a/b-c", "a.b")).toEqual(["a.b"]);
    expect(find("a.b axb (c) a/b-c", "(c)")).toEqual([]); // rendered as ©
    expect(find("`x[0] + $y / {z}-1`", "[0] + $y / {z}-1")).toHaveLength(1);
  });

  it("does not count the whitespace between blocks", () => {
    expect(find("one\n\ntwo\n\nthree four", " ")).toHaveLength(1);
  });

  it("finds nothing for an empty query", () => {
    expect(find("text", "")).toEqual([]);
  });

  it("searches diagram source only while it is shown", () => {
    const container = preview("```mermaid\nflowchart TB\n```\n");
    expect(findPreviewMatches(container, "flowchart")).toHaveLength(0);
    container
      .querySelector(".markpad-diagram")!
      .setAttribute("data-diagram-state", "error");
    expect(findPreviewMatches(container, "flowchart")).toHaveLength(1);
  });
});

describe("findPreviewMatches options", () => {
  function container(html: string): HTMLElement {
    const div = document.createElement("div");
    div.innerHTML = html;
    return div;
  }
  const base = { matchCase: false, wholeWord: false, regexp: false };

  it("matches case, whole words and regular expressions", () => {
    const el = container("<p>Cat cat category</p>");
    expect(findPreviewMatches(el, "cat", base)).toHaveLength(3);
    expect(findPreviewMatches(el, "cat", { ...base, matchCase: true })).toHaveLength(2);
    expect(findPreviewMatches(el, "cat", { ...base, wholeWord: true })).toHaveLength(2);
    expect(findPreviewMatches(el, "c\\w+y", { ...base, regexp: true })).toHaveLength(1);
    expect(findPreviewMatches(el, "(", { ...base, regexp: true })).toHaveLength(0);
    expect(findPreviewMatches(el, "x*", { ...base, regexp: true })).toHaveLength(0);
  });
});
