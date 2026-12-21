import { useEffect, useRef, type ReactNode } from "react";
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  ZOOM_LEVELS,
  type ThemeChoice,
} from "../lib/preferences";

export type Settings = {
  theme: ThemeChoice;
  autoSave: boolean;
  spellcheck: boolean;
  fontSize: number;
  zoom: number;
  remoteImages: boolean;
  updateCheck: boolean;
};

type SettingsDialogProps = {
  open: boolean;
  settings: Settings;
  onChange<K extends keyof Settings>(key: K, value: Settings[K]): void;
  onClose(): void;
};

const select =
  "rounded-md border border-[color:var(--border)] bg-[color:var(--bg)] px-2 py-1 text-sm text-[color:var(--text)] outline-none focus:ring-2 focus:ring-[color:var(--accent)]";

function Row({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-2">
      <label htmlFor={htmlFor} className="text-sm">
        {label}
      </label>
      {children}
    </div>
  );
}

function Toggle({ id, checked, onChange }: { id: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="size-4 accent-[color:var(--accent)]"
    />
  );
}

export default function SettingsDialog({ open, settings, onChange, onClose }: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const fontSizes: number[] = [];
  for (let px = FONT_SIZE_MIN; px <= FONT_SIZE_MAX; px++) fontSizes.push(px);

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
      aria-labelledby="settings-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg border border-[color:var(--border)] bg-[color:var(--panel)] p-0 text-[color:var(--text)] shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b border-[color:var(--border)] px-5 py-3">
        <h2 id="settings-title" className="text-base font-semibold">
          Settings
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-sm text-[color:var(--muted)] hover:bg-[color:var(--hover)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
        >
          Done
        </button>
      </div>
      <div className="divide-y divide-[color:var(--border)] px-5 py-2">
        <div className="py-1">
          <Row label="Theme" htmlFor="setting-theme">
            <select
              id="setting-theme"
              className={select}
              value={settings.theme}
              onChange={(e) => onChange("theme", e.target.value as ThemeChoice)}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Row>
          <Row label="Zoom" htmlFor="setting-zoom">
            <select
              id="setting-zoom"
              className={select}
              value={settings.zoom}
              onChange={(e) => onChange("zoom", Number(e.target.value))}
            >
              {ZOOM_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {Math.round(level * 100)}%
                </option>
              ))}
            </select>
          </Row>
        </div>
        <div className="py-1">
          <Row label="Editor font size" htmlFor="setting-font-size">
            <select
              id="setting-font-size"
              className={select}
              value={settings.fontSize}
              onChange={(e) => onChange("fontSize", Number(e.target.value))}
            >
              {fontSizes.map((px) => (
                <option key={px} value={px}>
                  {px} px
                </option>
              ))}
            </select>
          </Row>
          <Row label="Check spelling in Markdown" htmlFor="setting-spellcheck">
            <Toggle id="setting-spellcheck" checked={settings.spellcheck} onChange={(v) => onChange("spellcheck", v)} />
          </Row>
          <Row label="Save automatically" htmlFor="setting-autosave">
            <Toggle id="setting-autosave" checked={settings.autoSave} onChange={(v) => onChange("autoSave", v)} />
          </Row>
        </div>
        <div className="py-1">
          <Row label="Load images from the web" htmlFor="setting-remote-images">
            <Toggle
              id="setting-remote-images"
              checked={settings.remoteImages}
              onChange={(v) => onChange("remoteImages", v)}
            />
          </Row>
          <Row label="Check for updates" htmlFor="setting-updates">
            <Toggle id="setting-updates" checked={settings.updateCheck} onChange={(v) => onChange("updateCheck", v)} />
          </Row>
        </div>
      </div>
    </dialog>
  );
}
