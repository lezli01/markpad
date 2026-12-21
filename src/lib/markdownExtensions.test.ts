import { describe, expect, it } from "vitest";
import { markdownHeadings, renderMarkdown } from "./markdown";
import { toggleTaskInLine } from "./markdownExtensions";

function dom(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

describe("front matter", () => {
  const doc = "---\ntitle: Hello\ntags: [a, b]\n---\n\n# Body\n";

  it("renders as a metadata block, not a rule and a heading", () => {
    const root = dom(renderMarkdown(doc));
    expect(root.querySelector("hr")).toBeNull();
    const block = root.querySelector("pre.markpad-frontmatter");
    expect(block?.textContent).toContain("title: Hello");
    expect(block?.getAttribute("data-source-line")).toBe("1");
    expect(root.querySelector("h1")?.textContent).toBe("Body");
  });

  it("is left out of the outline", () => {
    expect(markdownHeadings(doc).map((h) => h.text)).toEqual(["Body"]);
  });

  it("only counts at the very top", () => {
    const root = dom(renderMarkdown("Intro\n\n---\na: b\n---\n"));
    expect(root.querySelector(".markpad-frontmatter")).toBeNull();
  });
});

describe("task lists", () => {
  it("renders checkboxes that know their source line", () => {
    const root = dom(renderMarkdown("Intro\n\n- [ ] todo\n- [x] done\n- plain\n"));
    const boxes = root.querySelectorAll<HTMLInputElement>("input.markpad-task");
    expect(boxes).toHaveLength(2);
    expect(boxes[0].checked).toBe(false);
    expect(boxes[1].checked).toBe(true);
    expect(boxes[0].dataset.taskLine).toBe("3");
    expect(boxes[1].dataset.taskLine).toBe("4");
    expect(root.querySelector("ul")?.className).toContain("contains-task-list");
    expect(root.querySelectorAll("li.task-list-item")).toHaveLength(2);
  });

  it("toggles the marker on a source line and nothing else", () => {
    expect(toggleTaskInLine("- [ ] write [x] tests")).toBe("- [x] write [x] tests");
    expect(toggleTaskInLine("  1. [X] done")).toBe("  1. [ ] done");
    expect(toggleTaskInLine("> * [ ] quoted")).toBe("> * [x] quoted");
    expect(toggleTaskInLine("- plain item")).toBeNull();
  });
});

describe("alerts", () => {
  it("turns a marked blockquote into a titled callout", () => {
    const root = dom(renderMarkdown("> [!WARNING]\n> Mind the gap.\n"));
    const quote = root.querySelector("blockquote");
    expect(quote?.className).toContain("markpad-alert-warning");
    expect(quote?.querySelector(".markpad-alert-title")?.textContent).toBe("Warning");
    expect(quote?.textContent).not.toContain("[!WARNING]");
    expect(quote?.textContent).toContain("Mind the gap.");
  });

  it("leaves ordinary quotes alone", () => {
    const root = dom(renderMarkdown("> just a quote\n"));
    expect(root.querySelector("blockquote")?.className).toBe("");
  });
});

describe("math", () => {
  it("emits placeholders for inline and display math", () => {
    const root = dom(renderMarkdown("Euler: $e^{i\\pi}+1=0$\n\n$$\n\\int_0^1 x\\,dx\n$$\n"));
    const inline = root.querySelector('[data-math="inline"]');
    expect(inline?.textContent).toBe("e^{i\\pi}+1=0");
    const display = root.querySelector('[data-math="display"]');
    expect(display?.textContent).toBe("\\int_0^1 x\\,dx");
    expect(display?.getAttribute("data-source-line")).toBe("3");
  });

  it("does not mistake prices for math", () => {
    const root = dom(renderMarkdown("It costs $5 and $10.\n"));
    expect(root.querySelector("[data-math]")).toBeNull();
  });
});

describe("GitHub extras", () => {
  it("renders footnotes, definition lists and emoji", () => {
    const root = dom(renderMarkdown("Text[^1] :tada:\n\n[^1]: The note.\n\nTerm\n: Definition\n"));
    expect(root.querySelector("sup.footnote-ref a")?.getAttribute("href")).toBe("#fn1");
    expect(root.querySelector("section.footnotes")?.textContent).toContain("The note.");
    expect(root.textContent).toContain("🎉");
    expect(root.querySelector("dl dt")?.textContent).toBe("Term");
  });

  it("highlights known languages and escapes unknown ones", () => {
    const root = dom(renderMarkdown("```js\nconst a = 1;\n```\n\n```nope\n<b>\n```\n"));
    expect(root.querySelector("code.language-js .hljs-keyword")?.textContent).toBe("const");
    expect(root.querySelector("code.language-nope")?.textContent).toBe("<b>\n");
  });
});

describe("image sources", () => {
  it("routes every image through the resolver", () => {
    const html = renderMarkdown('![a](img/a.png)\n\n<img src="b.png">\n\n![c](https://x.test/c.png)\n', {
      resolveImageSrc: (src) => (src.startsWith("https:") ? null : `asset://${src}`),
    });
    const imgs = dom(html).querySelectorAll("img");
    expect(imgs[0].getAttribute("src")).toBe("asset://img/a.png");
    expect(imgs[1].getAttribute("src")).toBe("asset://b.png");
    expect(imgs[2].hasAttribute("src")).toBe(false);
    expect(imgs[2].getAttribute("data-blocked-src")).toBe("https://x.test/c.png");
  });

  it("leaves images alone without a resolver", () => {
    const img = dom(renderMarkdown("![a](a.png)")).querySelector("img");
    expect(img?.getAttribute("src")).toBe("a.png");
  });
});
