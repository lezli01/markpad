import { describe, expect, it } from "vitest";
import { linkForPaste } from "./pasteLink";

describe("linkForPaste", () => {
  it("links selected text to a pasted URL", () => {
    expect(linkForPaste("the docs", " https://example.com/docs\n")).toBe(
      "[the docs](https://example.com/docs)",
    );
    expect(linkForPaste("mail me", "mailto:a@b.test")).toBe("[mail me](mailto:a@b.test)");
  });

  it("pastes normally otherwise", () => {
    expect(linkForPaste("", "https://example.com")).toBeNull();
    expect(linkForPaste("two\nlines", "https://example.com")).toBeNull();
    expect(linkForPaste("text", "not a url")).toBeNull();
    expect(linkForPaste("text", "https://a.test and more")).toBeNull();
    expect(linkForPaste("https://old.test", "https://new.test")).toBeNull();
  });
});
