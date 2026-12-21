import { useCallback, useEffect, useState } from "react";
import { listDirectory, type DirectoryEntry } from "../lib/workspaceSearch";
import { basename } from "../lib/paths";

type FileTreePanelProps = {
  /** The folder shown; shared with folder search. Null until one is chosen. */
  rootPath: string | null;
  /** Path of the active document, highlighted when it is in the tree. */
  activePath: string | null;
  onChooseFolder: () => void;
  onOpenFile: (path: string) => void;
  onClose: () => void;
};

type Folder = { entries: DirectoryEntry[] } | { error: string };

const iconButton =
  "inline-flex size-7 items-center justify-center rounded-md text-[color:var(--muted)] transition-colors hover:bg-[color:var(--hover)] hover:text-[color:var(--text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]";

const row =
  "flex w-full min-w-0 items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm text-[color:var(--text)] hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--accent)]";

function Chevron({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-3 shrink-0 text-[9px] text-[color:var(--muted)] transition-transform ${open ? "rotate-90" : ""}`}
    >
      ▶
    </span>
  );
}

export default function FileTreePanel({
  rootPath,
  activePath,
  onChooseFolder,
  onOpenFile,
  onClose,
}: FileTreePanelProps) {
  const [folders, setFolders] = useState<Record<string, Folder>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const load = useCallback(async (path: string) => {
    const result = await listDirectory(path);
    setFolders((prev) => ({
      ...prev,
      [path]: result.kind === "ok" ? { entries: result.entries } : { error: result.message },
    }));
  }, []);

  // Only the first level is read up front. (A new root remounts the panel —
  // App keys it by the path — so it always starts collapsed.)
  useEffect(() => {
    if (rootPath === null) return;
    let cancelled = false;
    void listDirectory(rootPath).then((result) => {
      if (cancelled) return;
      setFolders((prev) => ({
        ...prev,
        [rootPath]:
          result.kind === "ok" ? { entries: result.entries } : { error: result.message },
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [rootPath]);

  function refresh() {
    if (rootPath === null) return;
    for (const path of [rootPath, ...expanded]) void load(path);
  }

  function toggle(path: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
        if (!(path in folders)) void load(path);
      }
      return next;
    });
  }

  function renderFolder(path: string, depth: number) {
    const folder = folders[path];
    if (!folder) {
      return (
        <p className="py-1 text-xs text-[color:var(--muted)]" style={{ paddingLeft: depth * 12 + 20 }}>
          Loading…
        </p>
      );
    }
    if ("error" in folder) {
      return (
        <p className="py-1 text-xs text-[color:var(--muted)]" style={{ paddingLeft: depth * 12 + 20 }}>
          {folder.error}
        </p>
      );
    }
    if (folder.entries.length === 0) {
      return (
        <p className="py-1 text-xs text-[color:var(--muted)]" style={{ paddingLeft: depth * 12 + 20 }}>
          No documents
        </p>
      );
    }
    return (
      <ul role="group">
        {folder.entries.map((entry) => {
          const open = expanded.has(entry.path);
          const active = !entry.isDir && entry.path === activePath;
          return (
            <li key={entry.path} role="treeitem" aria-expanded={entry.isDir ? open : undefined} aria-selected={active}>
              <button
                type="button"
                className={`${row}${active ? " bg-[color:var(--accent-soft)] font-medium" : ""}`}
                style={{ paddingLeft: depth * 12 + 6 }}
                title={entry.path}
                onClick={() => (entry.isDir ? toggle(entry.path) : onOpenFile(entry.path))}
              >
                {entry.isDir ? <Chevron open={open} /> : <span className="w-3 shrink-0" />}
                <span className="truncate">{entry.name}</span>
              </button>
              {entry.isDir && open && renderFolder(entry.path, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Files">
      <header className="flex items-center gap-1 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={onChooseFolder}
          className="min-w-0 flex-1 truncate text-left text-xs font-semibold uppercase tracking-wide text-[color:var(--muted)] hover:text-[color:var(--text)] focus:outline-none focus-visible:underline"
          title={rootPath ? `${rootPath} — choose another folder` : "Choose a folder"}
        >
          {rootPath ? basename(rootPath) || rootPath : "Files"}
        </button>
        {rootPath && (
          <button type="button" className={iconButton} aria-label="Refresh" title="Refresh" onClick={refresh}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v5h-5" />
            </svg>
          </button>
        )}
        <button type="button" className={iconButton} aria-label="Back to recent files" title="Back to recent files" onClick={onClose}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="tree" aria-label="Folder contents">
        {rootPath === null ? (
          <div className="px-3 pt-4 text-center">
            <button
              type="button"
              onClick={onChooseFolder}
              className="rounded-md border border-[color:var(--border)] px-3 py-1.5 text-sm font-medium text-[color:var(--text)] hover:bg-[color:var(--hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
            >
              Open folder…
            </button>
          </div>
        ) : (
          renderFolder(rootPath, 0)
        )}
      </div>
    </section>
  );
}
