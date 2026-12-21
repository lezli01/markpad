import { describe, expect, it } from "vitest";
import { countWords, parseGoTo, readingMinutes } from "./textStats";

describe("countWords", () => {
  it("counts words, keeping contractions and hyphenations whole", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("# Hello, world!")).toBe(2);
    expect(countWords("don't over-think 3.14 — café")).toBe(4);
    expect(countWords("日本語 text")).toBe(2);
  });

  it("estimates reading time", () => {
    expect(readingMinutes(0)).toBe(0);
    expect(readingMinutes(10)).toBe(1);
    expect(readingMinutes(1150)).toBe(5);
  });
});

describe("parseGoTo", () => {
  it("reads a line, optionally with a column", () => {
    expect(parseGoTo("42")).toEqual({ line: 42, column: 1 });
    expect(parseGoTo(" 42:7 ")).toEqual({ line: 42, column: 7 });
    expect(parseGoTo("42,7")).toEqual({ line: 42, column: 7 });
  });

  it("rejects anything else", () => {
    expect(parseGoTo("")).toBeNull();
    expect(parseGoTo("0")).toBeNull();
    expect(parseGoTo("abc")).toBeNull();
    expect(parseGoTo("4:0")).toBeNull();
  });
});
