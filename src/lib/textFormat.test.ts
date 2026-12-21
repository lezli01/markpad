import { describe, expect, it } from "vitest";
import {
  applyLineEnding,
  asTextFormat,
  DEFAULT_FORMAT,
  detectLineEnding,
  formatLabel,
  normalizeLineEndings,
} from "./textFormat";

describe("line endings", () => {
  it("detects the majority style", () => {
    expect(detectLineEnding("a\r\nb\r\nc\n")).toBe("crlf");
    expect(detectLineEnding("a\nb\nc\r\n")).toBe("lf");
    expect(detectLineEnding("no breaks")).toBe("lf");
  });

  it("round-trips a CRLF file through the editor's LF form", () => {
    const raw = "# Title\r\n\r\nBody\r\n";
    const text = normalizeLineEndings(raw);
    expect(text).toBe("# Title\n\nBody\n");
    expect(applyLineEnding(text, detectLineEnding(raw))).toBe(raw);
  });

  it("leaves LF text alone", () => {
    expect(applyLineEnding("a\nb", "lf")).toBe("a\nb");
  });
});

describe("format", () => {
  it("labels a UTF-8 BOM but not UTF-16's", () => {
    expect(formatLabel({ encoding: "utf-8", bom: true, eol: "lf" })).toBe("UTF-8 with BOM");
    expect(formatLabel({ encoding: "utf-16le", bom: true, eol: "lf" })).toBe("UTF-16 LE");
  });

  it("validates a persisted record", () => {
    expect(asTextFormat({ encoding: "windows1252", bom: false, eol: "crlf" })).toEqual({
      encoding: "windows1252",
      bom: false,
      eol: "crlf",
    });
    expect(asTextFormat({ encoding: "ebcdic" })).toEqual(DEFAULT_FORMAT);
    expect(asTextFormat(null)).toEqual(DEFAULT_FORMAT);
  });
});
