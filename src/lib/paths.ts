// Small path helpers for the frontend. Paths stay in the platform's own form;
// only the separators are compared loosely.

export function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function dirname(path: string): string {
  const idx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return idx > 0 ? path.slice(0, idx) : path.slice(0, idx + 1);
}

/** `dir` joined with `name`, using the separator `dir` already uses. */
export function joinName(dir: string, name: string): string {
  const separator = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.endsWith(separator) ? `${dir}${name}` : `${dir}${separator}${name}`;
}

function segments(path: string): string[] {
  return path.split(/[\\/]/).filter((part, i) => part !== "" || i === 0);
}

/**
 * `target` relative to the folder holding `documentPath`, with `/` separators
 * as Markdown links use. Null when the two share no root (different drives),
 * where only an absolute link can work.
 */
export function relativeTo(documentPath: string, target: string): string | null {
  const from = segments(documentPath).slice(0, -1);
  const to = segments(target);
  const windows = /^[a-z]:$/i.test(to[0] ?? "");
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (from.length === 0 || !same(from[0], to[0])) return null;
  let common = 0;
  while (common < from.length && common < to.length - 1 && same(from[common], to[common])) {
    common++;
  }
  const up = from.length - common;
  return [...Array<string>(up).fill(".."), ...to.slice(common)].join("/");
}

/** A Markdown link destination: wrapped in `<>` when it has spaces or
    parentheses, which would otherwise end the link early. */
export function linkDestination(path: string): string {
  return /[\s()<>]/.test(path) ? `<${path.replace(/[<>]/g, encodeURIComponent)}>` : path;
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

export function isImagePath(path: string): boolean {
  const ext = basename(path).split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(ext);
}
