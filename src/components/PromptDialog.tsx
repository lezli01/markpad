import { useEffect, useRef, useState, type FormEvent } from "react";

// A modal that asks one thing: either a yes/no confirmation, or (with
// `initialValue`) a single line of text, such as a new file name.

type PromptDialogProps = {
  open: boolean;
  title: string;
  message?: string;
  /** When set, the dialog shows a text field starting with this value. */
  initialValue?: string;
  /** Selected when the field opens, e.g. a file name without its extension. */
  selectUpTo?: number;
  confirmLabel: string;
  /** A destructive action is styled as one. */
  destructive?: boolean;
  onConfirm(value: string): void;
  onCancel(): void;
};

const dialogShell =
  "m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-[color:var(--border)] bg-[color:var(--panel)] shadow-xl p-6 backdrop:bg-black/40 text-[color:var(--text)]";

const buttonBase =
  "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-[color:var(--text)] border border-[color:var(--border)] bg-transparent hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-colors";

const buttonPrimary =
  "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-[color:var(--accent-fg)] border border-transparent bg-[color:var(--accent)] hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-opacity disabled:opacity-40";

const buttonDanger =
  "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-white border border-transparent bg-red-600 hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 transition-colors";

export default function PromptDialog({
  open,
  title,
  message,
  initialValue,
  selectUpTo,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue ?? "");
  const asksText = initialValue !== undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setValue(initialValue ?? "");
      dialog.showModal();
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.setSelectionRange(0, selectUpTo ?? input.value.length);
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialValue, selectUpTo]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (asksText && value.trim() === "") return;
    onConfirm(value.trim());
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className={dialogShell}
      aria-labelledby="prompt-dialog-title"
    >
      <form onSubmit={submit}>
        <h2 id="prompt-dialog-title" className="text-base font-semibold mb-2">
          {title}
        </h2>
        {message && <p className="text-sm mb-4">{message}</p>}
        {asksText && (
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            aria-label={title}
            className="mb-4 w-full rounded-md border border-[color:var(--border)] bg-[color:var(--bg)] px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[color:var(--accent)]"
          />
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={buttonBase}>
            Cancel
          </button>
          <button
            type="submit"
            autoFocus={!asksText}
            disabled={asksText && value.trim() === ""}
            className={destructive ? buttonDanger : buttonPrimary}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
