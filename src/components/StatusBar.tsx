import { useMemo } from "react";
import { countWords, readingMinutes } from "../lib/textStats";
import {
  ENCODINGS,
  ENCODING_LABELS,
  type Encoding,
  type LineEnding,
  type TextFormat,
} from "../lib/textFormat";

export type CursorInfo = {
  line: number;
  column: number;
  /** Characters selected across all ranges; 0 for a plain caret. */
  selected: number;
};

type StatusBarProps = {
  text: string;
  cursor: CursorInfo | null;
  /** Word count is shown for prose (Markdown) only. */
  showWords: boolean;
  format: TextFormat;
  onFormatChange: (format: TextFormat) => void;
  onGoToLine: () => void;
  modKey: string;
};

// Every control here is a compact, borderless select or button: the bar is a
// readout first, and only reveals that a value is changeable on hover.
const control =
  "h-5 rounded px-1.5 text-[11px] text-[color:var(--muted)] bg-transparent hover:bg-[color:var(--hover)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-colors";

const option = "bg-[color:var(--bg)] text-[color:var(--text)]";

// UTF-8 is offered with and without a byte-order mark; the UTF-16 forms always
// carry one (the reader needs it to know the byte order).
type EncodingChoice = `${Encoding}` | "utf-8-bom";

function choiceFor(format: TextFormat): EncodingChoice {
  return format.encoding === "utf-8" && format.bom ? "utf-8-bom" : format.encoding;
}

function formatFor(choice: EncodingChoice, eol: LineEnding): TextFormat {
  if (choice === "utf-8-bom") return { encoding: "utf-8", bom: true, eol };
  const bom = choice === "utf-16le" || choice === "utf-16be";
  return { encoding: choice, bom, eol };
}

export default function StatusBar({
  text,
  cursor,
  showWords,
  format,
  onFormatChange,
  onGoToLine,
  modKey,
}: StatusBarProps) {
  const words = useMemo(() => (showWords ? countWords(text) : 0), [showWords, text]);
  const minutes = readingMinutes(words);

  return (
    <footer
      aria-label="Status"
      className="flex h-7 shrink-0 items-center gap-1 border-t border-[color:var(--border)] bg-[color:var(--panel)] px-2 text-[11px] text-[color:var(--muted)] tabular-nums select-none"
    >
      {cursor && (
        <button
          type="button"
          className={control}
          title={`Go to line (Ctrl+G)`}
          onClick={onGoToLine}
        >
          Ln {cursor.line}, Col {cursor.column}
          {cursor.selected > 0 && ` (${cursor.selected.toLocaleString()} selected)`}
        </button>
      )}
      {showWords && (
        <span
          className="px-1.5"
          title={`${text.length.toLocaleString()} characters · about ${minutes} min to read`}
        >
          {words.toLocaleString()} {words === 1 ? "word" : "words"}
        </span>
      )}
      <span className="flex-1" />
      <select
        className={control}
        aria-label="File encoding"
        title="File encoding"
        value={choiceFor(format)}
        onChange={(e) =>
          onFormatChange(formatFor(e.target.value as EncodingChoice, format.eol))
        }
      >
        {ENCODINGS.map((encoding) => (
          <option key={encoding} className={option} value={encoding}>
            {ENCODING_LABELS[encoding]}
          </option>
        ))}
        <option className={option} value="utf-8-bom">
          UTF-8 with BOM
        </option>
      </select>
      <select
        className={control}
        aria-label="Line endings"
        title={`Line endings (saved with ${modKey}+S)`}
        value={format.eol}
        onChange={(e) =>
          onFormatChange({ ...format, eol: e.target.value as LineEnding })
        }
      >
        <option className={option} value="lf">
          LF
        </option>
        <option className={option} value="crlf">
          CRLF
        </option>
      </select>
    </footer>
  );
}
