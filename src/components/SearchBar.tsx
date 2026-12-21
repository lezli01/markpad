import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  isValidSearch,
  type SearchOptions,
  type SearchStatus,
} from "../lib/documentSearch";

type SearchBarProps = {
  query: string;
  status: SearchStatus;
  modKey: string;
  focusRequest: number;
  options: SearchOptions;
  onOptionsChange: (options: SearchOptions) => void;
  /** Whether the replace row is shown. */
  replaceOpen: boolean;
  onReplaceOpenChange: (open: boolean) => void;
  replaceText: string;
  onReplaceTextChange: (text: string) => void;
  /** Replacing edits the source, so it is off while only the preview shows. */
  canReplace: boolean;
  onReplace: () => void;
  onReplaceAll: () => void;
  /** Bumped to move focus to the replace field (the replace shortcut). */
  replaceFocusRequest: number;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
};

const toggleButton =
  "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-1 text-[11px] font-semibold text-[color:var(--muted)] transition-colors hover:bg-[color:var(--hover)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] aria-pressed:bg-[color:var(--accent-soft)] aria-pressed:text-[color:var(--accent)]";

const textButton =
  "inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium text-[color:var(--text)] transition-colors hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";

const field =
  "flex min-w-0 flex-1 items-center gap-2 rounded-md border border-[color:var(--border)] bg-[color:var(--bg)] focus-within:ring-2 focus-within:ring-[color:var(--accent)]";

function OptionToggle({
  pressed,
  label,
  onToggle,
  children,
}: {
  pressed: boolean;
  label: string;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={toggleButton}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggle}
    >
      {children}
    </button>
  );
}

const iconButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-[color:var(--muted)] transition-colors hover:bg-[color:var(--hover)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

function searchStatusText(
  query: string,
  status: SearchStatus,
  valid: boolean,
): string {
  if (query === "") return "Type to search";
  if (!valid) return "Invalid pattern";
  if (status.total === 0) return "No results";
  if (status.current === 0) return `${status.total} results`;
  return `${status.current} of ${status.total}`;
}

export default function SearchBar({
  query,
  status,
  modKey,
  focusRequest,
  options,
  onOptionsChange,
  replaceOpen,
  onReplaceOpenChange,
  replaceText,
  onReplaceTextChange,
  canReplace,
  onReplace,
  onReplaceAll,
  replaceFocusRequest,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const replaceRef = useRef<HTMLInputElement | null>(null);
  const hasMatches = status.total > 0;
  const valid = isValidSearch(query, options);
  const statusText = searchStatusText(query, status, valid);

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  useLayoutEffect(() => {
    if (replaceFocusRequest === 0) return;
    replaceRef.current?.focus();
    replaceRef.current?.select();
  }, [replaceFocusRequest]);

  function toggle(key: keyof SearchOptions) {
    onOptionsChange({ ...options, [key]: !options[key] });
  }

  function handleReplaceKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || !canReplace) return;
    event.preventDefault();
    // Mod+Enter replaces everything, as in most editors.
    if (event.metaKey || event.ctrlKey) onReplaceAll();
    else onReplace();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (event.shiftKey) onPrevious();
    else onNext();
  }

  return (
    <div
      role="search"
      aria-label="Find in document"
      // One grid for both rows, so the find and replace fields share a column
      // whatever sits beside each of them.
      className="grid shrink-0 grid-cols-[auto_minmax(0,28rem)_auto] items-center justify-end gap-x-2 gap-y-1.5 border-b border-[color:var(--border)] bg-[color:var(--panel)] px-3 py-2 max-sm:fixed max-sm:inset-x-2 max-sm:top-14 max-sm:z-30 max-sm:rounded-lg max-sm:border max-sm:shadow-lg"
    >
      <button
        type="button"
        className={iconButton}
        aria-expanded={replaceOpen}
        aria-label={replaceOpen ? "Hide replace" : "Show replace"}
        title={replaceOpen ? "Hide replace" : "Replace"}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onReplaceOpenChange(!replaceOpen)}
      >
        <span
          aria-hidden="true"
          className={`text-xs transition-transform ${replaceOpen ? "rotate-90" : ""}`}
        >
          ▶
        </span>
      </button>
      <label className={field}>
        <span className="sr-only">Find in document</span>
        <span className="pointer-events-none ml-2 text-[color:var(--muted)]">
          <SearchIcon />
        </span>
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          spellCheck={false}
          placeholder="Find in document"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--muted)]"
        />
        <span className="mr-1 flex items-center gap-0.5">
          <OptionToggle
            pressed={options.matchCase}
            label="Match case"
            onToggle={() => toggle("matchCase")}
          >
            Aa
          </OptionToggle>
          <OptionToggle
            pressed={options.wholeWord}
            label="Whole word"
            onToggle={() => toggle("wholeWord")}
          >
            <span className="underline decoration-1 underline-offset-2">
              ab
            </span>
          </OptionToggle>
          <OptionToggle
            pressed={options.regexp}
            label="Regular expression"
            onToggle={() => toggle("regexp")}
          >
            .*
          </OptionToggle>
        </span>
      </label>
      <div className="flex items-center gap-2">
        <span
          role="status"
          aria-live="polite"
          className="min-w-20 text-right text-xs tabular-nums text-[color:var(--muted)]"
        >
          {statusText}
        </span>
        <div
          className="flex items-center gap-0.5"
          role="group"
          aria-label="Match navigation"
        >
          <button
            type="button"
            className={iconButton}
            disabled={!hasMatches}
            aria-label="Previous match"
            title="Previous match (Shift+Enter)"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onPrevious}
          >
            <span aria-hidden="true">↑</span>
          </button>
          <button
            type="button"
            className={iconButton}
            disabled={!hasMatches}
            aria-label="Next match"
            title="Next match (Enter)"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onNext}
          >
            <span aria-hidden="true">↓</span>
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label="Close search"
            title="Close search (Escape)"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClose}
          >
            <span className="text-lg leading-none" aria-hidden="true">
              ×
            </span>
          </button>
        </div>
      </div>
      {replaceOpen && (
        <>
          <label className={`${field} col-start-2`}>
            <span className="sr-only">Replace with</span>
            <input
              ref={replaceRef}
              type="text"
              value={replaceText}
              onChange={(event) => onReplaceTextChange(event.target.value)}
              onKeyDown={handleReplaceKeyDown}
              autoComplete="off"
              spellCheck={false}
              placeholder={
                canReplace ? "Replace with" : "Show the editor to replace"
              }
              disabled={!canReplace}
              // Starts where the find text does, past the search icon (ml-2 + 15px + gap-2).
              className="min-w-0 flex-1 bg-transparent py-1.5 pl-[31px] pr-2 text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--muted)] disabled:cursor-not-allowed"
            />
          </label>
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              className={textButton}
              disabled={!canReplace || !hasMatches}
              title="Replace (Enter)"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onReplace}
            >
              Replace
            </button>
            <button
              type="button"
              className={textButton}
              disabled={!canReplace || !hasMatches}
              title={`Replace all (${modKey}+Enter)`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onReplaceAll}
            >
              Replace all
            </button>
          </div>
        </>
      )}
    </div>
  );
}
