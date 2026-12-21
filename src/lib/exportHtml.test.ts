import { describe, expect, it } from "vitest";
import { clipboardHtml, exportHtmlDocument, printFileName } from "./exportHtml";

const target = { documentPath: "/notes/doc.md", allowRemoteImages: false };

describe("export", () => {
  it("writes a standalone page with relative images kept relative", async () => {
    const html = await exportHtmlDocument(
      "# Title <x>\n\n![pic](img/a.png)\n\n- [x] done\n",
      "A <b>",
      { ...target, exportPath: "/notes/doc.html" },
    );
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain("<title>A &lt;b&gt;</title>");
    expect(html).toContain('src="img/a.png"');
    expect(html).not.toContain("data-source-line");
    expect(html).toMatch(/<input[^>]*disabled/);
  });

  it("finds images from an export in another folder", async () => {
    const html = await exportHtmlDocument("![pic](<a b.png>)", "t", {
      ...target,
      exportPath: "/notes/out/doc.html",
    });
    expect(html).toContain('src="../a%20b.png"');
    const elsewhere = await exportHtmlDocument("![pic](a.png)", "t", {
      ...target,
      exportPath: "/other/doc.html",
    });
    expect(elsewhere).toContain('src="../notes/a.png"');
  });

  it("copies the content alone", async () => {
    const html = await clipboardHtml("**bold**", target);
    expect(html.trim()).toBe("<p><strong>bold</strong></p>");
  });

  it("names the printout after the file", () => {
    expect(printFileName("notes.md")).toBe("notes");
    expect(printFileName("plan.markdown")).toBe("plan");
    expect(printFileName("data.json")).toBe("data.json");
  });
});
