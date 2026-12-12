import { useEffect, useRef } from "react";

type UpdateDialogProps = {
  /** The offered version; the dialog is open while this is set. */
  version: string | null;
  /** False when the update has to be downloaded by hand. */
  canInstall: boolean;
  onUpdate: () => void;
  onLater: () => void;
  onSkip: () => void;
  onWhatsNew: () => void;
};

const dialogShell =
  "m-auto rounded-lg border border-[color:var(--border)] bg-[color:var(--panel)] shadow-xl p-6 max-w-md backdrop:bg-black/40 text-[color:var(--text)]";

const buttonBase =
  "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-[color:var(--text)] border border-[color:var(--border)] bg-transparent hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-colors";

const buttonPrimary =
  "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-[color:var(--accent-fg)] border border-transparent bg-[color:var(--accent)] hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] transition-opacity";

const linkButton =
  "rounded-sm text-sm text-[color:var(--accent)] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]";

export default function UpdateDialog({
  version,
  canInstall,
  onUpdate,
  onLater,
  onSkip,
  onWhatsNew,
}: UpdateDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (version !== null && !dialog.open) {
      dialog.showModal();
      // Never Update: a stray Enter must not start a download.
      laterRef.current?.focus();
    } else if (version === null && dialog.open) {
      dialog.close();
    }
  }, [version]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onLater();
      }}
      className={dialogShell}
      aria-labelledby="update-dialog-title"
      aria-describedby="update-dialog-message"
    >
      <h2 id="update-dialog-title" className="text-base font-semibold mb-2">
        MarkPad {version} is available
      </h2>
      <p id="update-dialog-message" className="text-sm mb-2">
        {canInstall
          ? "You can keep writing while it downloads. MarkPad restarts only when you choose to."
          : "This copy was installed from an rpm package, so download the new one and install it yourself."}
      </p>
      <button type="button" onClick={onWhatsNew} className={`${linkButton} mb-4`}>
        What's new
      </button>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onSkip} className={buttonBase}>
          Skip this version
        </button>
        <button
          ref={laterRef}
          type="button"
          onClick={onLater}
          className={buttonBase}
        >
          Later
        </button>
        <button type="button" onClick={onUpdate} className={buttonPrimary}>
          {canInstall ? "Update" : "Open download page"}
        </button>
      </div>
    </dialog>
  );
}
