import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { parseGoTo, type GoToTarget } from "../lib/textStats";

type GoToLineBarProps = {
  lineCount: number;
  focusRequest: number;
  onGo: (target: GoToTarget) => void;
  onClose: () => void;
};

export default function GoToLineBar({
  lineCount,
  focusRequest,
  onGo,
  onClose,
}: GoToLineBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState("");
  const target = parseGoTo(value);
  const invalid = value.trim() !== "" && target === null;

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Enter" && target) {
      event.preventDefault();
      onGo({ ...target, line: Math.min(target.line, lineCount) });
    }
  }

  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-[color:var(--border)] bg-[color:var(--panel)] px-3">
      <label className="flex min-w-0 flex-1 items-center rounded-md border border-[color:var(--border)] bg-[color:var(--bg)] focus-within:ring-2 focus-within:ring-[color:var(--accent)] sm:max-w-xs">
        <span className="sr-only">Go to line</span>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={onClose}
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          placeholder={`Go to line (1–${lineCount}), or line:column`}
          aria-invalid={invalid}
          className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--muted)] aria-invalid:text-amber-600"
        />
      </label>
    </div>
  );
}
