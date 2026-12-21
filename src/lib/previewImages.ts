// Where an image in the preview is loaded from. The webview serves markpad's
// own frontend, so a relative `![](img/shot.png)` would otherwise resolve
// against the app instead of the document's folder and never show.

import { joinPath } from "./previewLinks";

export type ImageSourceOptions = {
  /** Remote (http/https) images load only when this is on. */
  allowRemote: boolean;
  /** Turn an absolute file path into a URL the webview can load. */
  toFileUrl: (path: string) => string;
};

const SCHEME = /^[a-z][a-z\d+.-]+:/i;

function isAbsolutePath(path: string): boolean {
  return path.startsWith("/") || /^[a-z]:[\\/]/i.test(path) || path.startsWith("\\\\");
}

/**
 * @param documentPath the file being previewed; null for an untitled draft,
 *   whose relative images have no folder to come from.
 * @returns the URL to load, or null to show no image.
 */
export function resolveImageSrc(
  src: string,
  documentPath: string | null,
  { allowRemote, toFileUrl }: ImageSourceOptions,
): string | null {
  const trimmed = src.trim();
  if (trimmed === "") return null;
  if (/^data:image\//i.test(trimmed)) return trimmed;

  if (SCHEME.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    if (url.protocol === "http:" || url.protocol === "https:") {
      return allowRemote ? url.href : null;
    }
    if (url.protocol === "file:" && (url.host === "" || url.host === "localhost")) {
      let path = decodeURIComponent(url.pathname);
      if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
      return toFileUrl(path);
    }
    return null;
  }

  let path = trimmed.replace(/[?#].*$/, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    // Malformed %-sequence — use the path as written.
  }
  if (isAbsolutePath(path)) return toFileUrl(path);
  if (documentPath === null) return null;
  return toFileUrl(joinPath(documentPath, path));
}
