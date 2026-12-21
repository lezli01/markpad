const URL_ONLY = /^(?:https?:\/\/|mailto:)\S+$/i;

/**
 * What pasting `pasted` over the selected `label` should insert: a Markdown
 * link when a lone URL lands on ordinary one-line text, otherwise null (paste
 * normally). Selecting a URL and pasting another one replaces it, as usual.
 */
export function linkForPaste(label: string, pasted: string): string | null {
  const url = pasted.trim();
  if (label === "" || label.includes("\n")) return null;
  if (!URL_ONLY.test(url) || URL_ONLY.test(label.trim())) return null;
  return `[${label}](${url})`;
}
