import { useEffect, useRef, useState } from "react";
import type { UpdateState } from "../lib/updates";

type UpdatePopoverProps = {
  currentVersion: string | null;
  state: UpdateState;
  /** False when the update has to be downloaded by hand. */
  canInstall: boolean;
  autoCheck: boolean;
  onSetAutoCheck: (on: boolean) => void;
  onCheckNow: () => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
  onRetry: () => void;
  onOpenRelease: (version: string | null) => void;
};

const iconButton =
  "relative inline-flex items-center justify-center rounded-md p-1.5 text-[color:var(--muted)] bg-transparent hover:text-[color:var(--text)] hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-colors";

const popoverShell =
  "absolute right-0 top-full z-50 mt-2 w-72 rounded-md border border-[color:var(--border)] bg-[color:var(--panel)] p-4 text-sm text-[color:var(--text)] shadow-lg";

const buttonBase =
  "inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium text-[color:var(--text)] border border-[color:var(--border)] bg-transparent hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

const buttonPrimary =
  "inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium text-[color:var(--accent-fg)] border border-transparent bg-[color:var(--accent)] hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-opacity";

const ERROR_TITLES = {
  check: "Couldn't check for updates.",
  download: "Couldn't download the update.",
  install: "Couldn't finish the update.",
} as const;

function UpdateIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v8M8.5 12l3.5 3.5 3.5-3.5" />
    </svg>
  );
}

function percentOf(state: UpdateState): number | null {
  if (state.phase !== "downloading" || !state.total) return null;
  return Math.min(100, Math.floor((state.received / state.total) * 100));
}

function statusText(state: UpdateState, percent: number | null): string {
  switch (state.phase) {
    case "idle":
      return "";
    case "checking":
      return "Checking for updates…";
    case "up-to-date":
      return "MarkPad is up to date.";
    case "available":
      return `MarkPad ${state.version} is available.`;
    case "downloading":
      return `Downloading MarkPad ${state.version}…${percent === null ? "" : ` ${percent}%`}`;
    case "ready":
      return `MarkPad ${state.version} is ready to install. Unsaved drafts are kept.`;
    case "installing":
      return `Installing MarkPad ${state.version}…`;
    case "error":
      return ERROR_TITLES[state.step];
  }
}

export default function UpdatePopover({
  currentVersion,
  state,
  canInstall,
  autoCheck,
  onSetAutoCheck,
  onCheckNow,
  onDownload,
  onCancelDownload,
  onInstall,
  onRetry,
  onOpenRelease,
}: UpdatePopoverProps) {
  const [opened, setOpened] = useState(false);
  const [dismissedError, setDismissedError] = useState<UpdateState | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Errors only ever follow something the user started, so they open by
  // themselves instead of waiting to be found.
  const open = opened || (state.phase === "error" && dismissedError !== state);

  useEffect(() => {
    if (!open) return;
    function dismiss() {
      setOpened(false);
      setDismissedError(state);
    }
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) dismiss();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (rootRef.current?.contains(document.activeElement)) {
        buttonRef.current?.focus();
      }
      dismiss();
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, state]);

  const percent = percentOf(state);
  const status = statusText(state, percent);
  const marked =
    state.phase === "available" ||
    state.phase === "ready" ||
    state.phase === "error";
  const active = state.phase === "downloading" || state.phase === "installing";
  const label = status === "" ? "Updates" : `Updates: ${status}`;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        className={`${iconButton}${active || marked ? " text-[color:var(--accent)]" : ""}`}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        onClick={() => {
          setOpened(!open);
          setDismissedError(state);
        }}
      >
        <UpdateIcon />
        {marked && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-[color:var(--accent)]"
          />
        )}
        {active && (
          <span
            aria-hidden="true"
            className="absolute inset-x-1 bottom-0 h-0.5 overflow-hidden rounded-full bg-[color:var(--border)]"
          >
            <span
              className={`block h-full bg-[color:var(--accent)]${percent === null ? " animate-pulse" : ""}`}
              style={{ width: `${percent ?? 100}%` }}
            />
          </span>
        )}
      </button>
      {open && (
        <div className={popoverShell} role="dialog" aria-label="Updates">
          <p className="font-medium">MarkPad {currentVersion ?? ""}</p>
          <div role="status">
            {status !== "" && (
              <p className="mt-1 text-[color:var(--muted)]">{status}</p>
            )}
            {state.phase === "error" && (
              <p className="mt-1 break-words text-xs text-[color:var(--muted)]">
                {state.message}
              </p>
            )}
          </div>
          {state.phase === "downloading" && (
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color:var(--border)]"
              role="progressbar"
              aria-label="Download progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent ?? undefined}
            >
              <div
                className={`h-full bg-[color:var(--accent)]${percent === null ? " animate-pulse" : ""}`}
                style={{ width: `${percent ?? 100}%` }}
              />
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {(state.phase === "idle" ||
              state.phase === "up-to-date" ||
              state.phase === "checking") && (
              <button
                type="button"
                className={buttonBase}
                disabled={state.phase === "checking"}
                onClick={onCheckNow}
              >
                Check now
              </button>
            )}
            {state.phase === "available" && (
              <>
                <button
                  type="button"
                  className={buttonPrimary}
                  onClick={
                    canInstall ? onDownload : () => onOpenRelease(state.version)
                  }
                >
                  {canInstall ? "Update" : "Open download page"}
                </button>
                <button type="button" className={buttonBase} onClick={onCheckNow}>
                  Check now
                </button>
              </>
            )}
            {state.phase === "downloading" && (
              <button
                type="button"
                className={buttonBase}
                onClick={onCancelDownload}
              >
                Cancel
              </button>
            )}
            {state.phase === "ready" && (
              <button type="button" className={buttonPrimary} onClick={onInstall}>
                Restart to update
              </button>
            )}
            {state.phase === "error" && (
              <>
                <button type="button" className={buttonPrimary} onClick={onRetry}>
                  Retry
                </button>
                <button
                  type="button"
                  className={buttonBase}
                  onClick={() => onOpenRelease(state.version)}
                >
                  Open release page
                </button>
              </>
            )}
          </div>
          <label className="mt-3 flex cursor-pointer select-none items-center gap-2 border-t border-[color:var(--border)] pt-3">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[color:var(--accent)]"
              checked={autoCheck}
              onChange={(e) => onSetAutoCheck(e.target.checked)}
            />
            <span>Check for updates automatically</span>
          </label>
        </div>
      )}
    </div>
  );
}
