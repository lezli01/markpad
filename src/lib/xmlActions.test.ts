import { describe, expect, it } from "vitest";
import { applyXmlTextAction, xmlDiagnostics } from "./xmlActions";

function format(text: string): string {
  const result = applyXmlTextAction(text, "format");
  if (result.kind !== "ok") throw new Error(result.message);
  // Formatting what Format produced must change nothing.
  expect(applyXmlTextAction(result.text, "format")).toEqual(result);
  return result.text;
}

function minify(text: string): string {
  const result = applyXmlTextAction(text, "minify");
  if (result.kind !== "ok") throw new Error(result.message);
  return result.text;
}

/** Each diagnostic as [underlined text, message]. */
function problems(text: string): [string, string][] {
  return xmlDiagnostics(text).map((d) => [text.slice(d.from, d.to), d.message]);
}

describe("format", () => {
  it("indents nested elements by two spaces", () => {
    expect(format('<?xml version="1.0"?><a><b><c/></b><d>x</d></a>')).toBe(
      '<?xml version="1.0"?>\n<a>\n  <b>\n    <c/>\n  </b>\n  <d>x</d>\n</a>',
    );
  });

  it("leaves mixed text exactly as written", () => {
    const p = "<p>Hello <b>you</b>,\n   <i> <u/> </i></p>";
    expect(format(`<a>${p}</a>`)).toBe(`<a>\n  ${p}\n</a>`);
  });

  it("leaves CDATA, references and whitespace-only text alone", () => {
    for (const el of [
      "<s> </s>",
      "<s><![CDATA[ <x> ]]></s>",
      "<s>&#10;<b/></s>",
      "<s> <b/></s>",
      "<s></s>",
    ]) {
      expect(format(`<a>${el}</a>`)).toBe(`<a>\n  ${el}\n</a>`);
    }
  });

  it('respects xml:space="preserve"', () => {
    const el = '<s xml:space="preserve"> <b/> <b/> </s>';
    expect(format(`<a>${el}</a>`)).toBe(`<a>\n  ${el}\n</a>`);
  });

  it("does not add space between the tspans of an SVG text", () => {
    const el = "<text><tspan>a</tspan><tspan>b</tspan></text>";
    expect(format(`<svg>${el}</svg>`)).toBe(`<svg>\n  ${el}\n</svg>`);
  });

  it("keeps comments, trailing remarks and single blank lines", () => {
    expect(
      format("<a>\n<b/> <!-- about b -->\n\n\n\n<!-- two\n lines -->\n<c/>\n</a>\n"),
    ).toBe(
      "<a>\n  <b/> <!-- about b -->\n\n  <!-- two\n lines -->\n  <c/>\n</a>\n",
    );
  });

  it("moves the continuation lines of a split tag along with it", () => {
    expect(format('<a>\n<b x="1"\n   y="2"\n/>\n</a>')).toBe(
      '<a>\n  <b x="1"\n     y="2"\n  />\n</a>',
    );
    expect(format('<a>\n\t\t<b\n\t\t\tx="1"/>\n</a>')).toBe(
      '<a>\n  <b\n    x="1"/>\n</a>',
    );
  });

  it("does not touch line breaks inside an attribute value", () => {
    expect(format('<a>\n<b d="M0\n L1"/>\n</a>')).toBe(
      '<a>\n  <b d="M0\n L1"/>\n</a>',
    );
  });

  it("is not confused by > in values or a doctype subset", () => {
    expect(
      format('<!DOCTYPE a [\n<!ENTITY e "]>">\n<!-- it\'s -->\n]><a><b x=">"/>&e;</a>'),
    ).toBe('<!DOCTYPE a [\n<!ENTITY e "]>">\n<!-- it\'s -->\n]>\n<a><b x=">"/>&e;</a>');
  });

  it("takes a doctype with many pieces in its stride", () => {
    const doctype = `<!DOCTYPE a [${"<!--x--><?p ]>'?>".repeat(5000)}]>`;
    expect(format(`${doctype}<a/>`)).toBe(`${doctype}\n<a/>`);
  });

  it("handles a byte order mark and Windows line endings", () => {
    expect(format("﻿<a>\r\n<b/>\r\n</a>\r\n")).toBe(
      "﻿<a>\n  <b/>\n</a>\n",
    );
  });

  it("leaves an empty buffer alone", () => {
    expect(format(" \n")).toBe(" \n");
  });

  it("reports invalid XML instead of rewriting it", () => {
    expect(applyXmlTextAction("<a><b></a>", "format")).toEqual({
      kind: "error",
      message: "Not valid XML: unclosed tag: b",
    });
  });
});

describe("minify", () => {
  it("drops only the whitespace between elements", () => {
    expect(
      minify(
        '<?xml version="1.0"?>\n<a>\n  <!-- kept -->\n  <b  x="1" />\n  <p>one <i>two</i> </p>\n  <s> </s>\n</a>\n',
      ),
    ).toBe(
      '<?xml version="1.0"?><a><!-- kept --><b  x="1" /><p>one <i>two</i> </p><s> </s></a>',
    );
  });
});

describe("xmlDiagnostics", () => {
  it("accepts well-formed documents and empty buffers", () => {
    expect(problems("")).toEqual([]);
    expect(problems("\n ")).toEqual([]);
    expect(problems('<?xml version="1.0"?>\n<a b="&lt;">&#65;&amp;</a>')).toEqual([]);
  });

  it("points at the tag that was never closed", () => {
    expect(problems("<a><b></a>")).toEqual([["<b", "unclosed tag: b"]]);
    expect(problems("<a><b></b>")).toEqual([["<a", "unclosed tag: a"]]);
  });

  it("points at a stray closing tag, without the errors it causes", () => {
    expect(problems("<a></b></a>")).toEqual([
      ["</b>", "unmatched closing tag: b"],
    ]);
  });

  it("explains a bare ampersand and still checks the rest", () => {
    expect(problems("<a>AT&T <!-- & --><![CDATA[&]]>&nope;</a>")).toEqual([
      ["&", "a literal & must be written as &amp;"],
      ["&nope;", "undefined entity: &nope;"],
    ]);
  });

  it("knows the entities a doctype declares", () => {
    expect(problems('<!DOCTYPE a [<!ENTITY e "x">]><a>&e;&f;</a>')).toEqual([
      ["&f;", "undefined entity: &f;"],
    ]);
    expect(
      problems('<!DOCTYPE html PUBLIC "x" "y.dtd"><html>&nbsp;</html>'),
    ).toEqual([]);
  });

  it("finds duplicate attributes and second roots", () => {
    expect(problems("<a x='1' x='2'/>")).toEqual([
      ["<a x='1' x='2'/>", "duplicate attribute: x"],
    ]);
    expect(problems("<a/><b/>")).toHaveLength(1);
  });

  it("stays in range for a truncated document", () => {
    for (const text of ["<", "<a", "<a b", '<a b="', "<!-- x", "&", "hello"]) {
      const found = xmlDiagnostics(text);
      expect(found.length).toBeGreaterThan(0);
      for (const { from, to } of found) {
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to).toBeGreaterThan(from);
        expect(to).toBeLessThanOrEqual(text.length);
      }
    }
  });
});
