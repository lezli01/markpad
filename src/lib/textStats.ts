// Figures for the status bar.

const WORD = /[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu;

/** Words a reader would count: runs of letters and digits, with inner
    apostrophes, hyphens and dots (don't, well-known, 3.14) kept whole. */
export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

const WORDS_PER_MINUTE = 230;

/** Whole minutes to read `words`, at least one for any text at all. */
export function readingMinutes(words: number): number {
  return words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

export type GoToTarget = { line: number; column: number };

/**
 * Parse what was typed into "Go to line": `42`, `42:7` or `42,7`. Columns are
 * 1-based like lines; a missing one means the start of the line.
 */
export function parseGoTo(input: string): GoToTarget | null {
  const match = /^\s*(\d+)\s*(?:[:,]\s*(\d+))?\s*$/.exec(input);
  if (!match) return null;
  const line = Number(match[1]);
  const column = match[2] === undefined ? 1 : Number(match[2]);
  if (line < 1 || column < 1) return null;
  return { line, column };
}
