import { useEffect, useMemo, useRef } from "react";
import { shortcutGroups } from "../lib/shortcuts";

type ShortcutsDialogProps = {
  open: boolean;
  isMac: boolean;
  onClose(): void;
};

export default function ShortcutsDialog({ open, isMac, onClose }: ShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const groups = useMemo(() => shortcutGroups(isMac), [isMac]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby="shortcuts-title"
      className="m-auto max-h-[min(40rem,calc(100vh-4rem))] w-[min(44rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-[color:var(--border)] bg-[color:var(--panel)] p-0 text-[color:var(--text)] shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b border-[color:var(--border)] px-5 py-3">
        <h2 id="shortcuts-title" className="text-base font-semibold">
          Keyboard shortcuts
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-sm text-[color:var(--muted)] hover:bg-[color:var(--hover)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
        >
          Done
        </button>
      </div>
      <div className="grid max-h-[calc(min(40rem,100vh-4rem)-3.25rem)] grid-cols-1 gap-x-8 gap-y-5 overflow-y-auto px-5 py-4 sm:grid-cols-2">
        {groups.map((group) => (
          <section key={group.title}>
            <h3 className="mb-1.5 text-xs font-semibold text-[color:var(--muted)]">{group.title}</h3>
            <dl className="text-sm">
              {group.shortcuts.map((s) => (
                <div key={s.action} className="flex items-baseline justify-between gap-4 py-1">
                  <dt>{s.action}</dt>
                  <dd>
                    <kbd className="whitespace-nowrap rounded border border-[color:var(--border)] bg-[color:var(--bg)] px-1.5 py-0.5 font-sans text-xs text-[color:var(--muted)]">
                      {s.keys}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
