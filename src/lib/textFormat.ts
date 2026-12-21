// How a document's text is laid out on disk, kept beside the buffer so a save
// writes the file back the way it was found. The editor itself only ever sees
// `\n` line endings and no byte-order mark; this records what to restore.
//
// Encoding and BOM are decoded on the Rust side (src-tauri/src/text_file.rs);
// line endings are detected and restored here, since they only concern text.

export type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "windows1252";
export type LineEnding = "lf" | "crlf";

export type TextFormat = {
  encoding: Encoding;
  bom: boolean;
  eol: LineEnding;
};

export const ENCODINGS: readonly Encoding[] = [
  "utf-8",
  "utf-16le",
  "utf-16be",
  "windows1252",
];

export const ENCODING_LABELS: Record<Encoding, string> = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
  windows1252: "Windows-1252",
};

/** What a brand-new document is written as. */
export const DEFAULT_FORMAT: TextFormat = { encoding: "utf-8", bom: false, eol: "lf" };

export function sameFormat(a: TextFormat, b: TextFormat): boolean {
  return a.encoding === b.encoding && a.bom === b.bom && a.eol === b.eol;
}

export function formatLabel(format: TextFormat): string {
  const base = ENCODING_LABELS[format.encoding];
  // UTF-16 always carries its mark; only UTF-8's is worth calling out.
  return format.encoding === "utf-8" && format.bom ? `${base} with BOM` : base;
}

/** The line ending most lines of `raw` use; LF for a file with no line breaks. */
export function detectLineEnding(raw: string): LineEnding {
  let crlf = 0;
  let lf = 0;
  for (let i = raw.indexOf("\n"); i !== -1; i = raw.indexOf("\n", i + 1)) {
    if (i > 0 && raw.charCodeAt(i - 1) === 13) crlf++;
    else lf++;
  }
  return crlf > lf ? "crlf" : "lf";
}

/** Text as the editor holds it: `\n` only. */
export function normalizeLineEndings(raw: string): string {
  return raw.replace(/\r\n?/g, "\n");
}

/** Text as it goes back to disk. */
export function applyLineEnding(text: string, eol: LineEnding): string {
  return eol === "crlf" ? text.replace(/\n/g, "\r\n") : text;
}

export function asEncoding(value: unknown): Encoding | null {
  return typeof value === "string" && (ENCODINGS as readonly string[]).includes(value)
    ? (value as Encoding)
    : null;
}

/** Validate a format read back from the session file; anything odd → default. */
export function asTextFormat(value: unknown): TextFormat {
  if (value === null || typeof value !== "object") return DEFAULT_FORMAT;
  const v = value as Record<string, unknown>;
  const encoding = asEncoding(v.encoding);
  if (encoding === null) return DEFAULT_FORMAT;
  return {
    encoding,
    bom: v.bom === true,
    eol: v.eol === "crlf" ? "crlf" : "lf",
  };
}
