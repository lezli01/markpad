// The keyboard shortcuts reference (Help ▸ Keyboard Shortcuts, F1). "Mod"
// stands for ⌘ on macOS and Ctrl elsewhere; keys are listed as pressed.

export type Shortcut = { keys: string; action: string };
export type ShortcutGroup = { title: string; shortcuts: Shortcut[] };

export function shortcutGroups(isMac: boolean): ShortcutGroup[] {
  const mod = isMac ? "⌘" : "Ctrl";
  const alt = isMac ? "⌥" : "Alt";
  const shift = isMac ? "⇧" : "Shift";
  const join = (...keys: string[]) => keys.join(isMac ? "" : "+");
  const m = (...keys: string[]) => join(mod, ...keys);
  return [
    {
      title: "Files",
      shortcuts: [
        { keys: m("N"), action: "New file" },
        { keys: m("O"), action: "Open file" },
        { keys: m("S"), action: "Save" },
        { keys: m(shift, "S"), action: "Save as" },
        { keys: m(alt, "S"), action: "Save all" },
        { keys: m("W"), action: "Close file" },
        { keys: m(shift, "T"), action: "Reopen closed file" },
        { keys: join("Ctrl", "Tab"), action: "Next file" },
        { keys: join("Ctrl", shift, "Tab"), action: "Previous file" },
        { keys: m("P"), action: "Print or save as PDF" },
      ],
    },
    {
      title: "Search",
      shortcuts: [
        { keys: m("F"), action: "Find" },
        { keys: isMac ? m(alt, "F") : join("Ctrl", "H"), action: "Replace" },
        { keys: m(shift, "F"), action: "Find in files" },
        { keys: join("Ctrl", "G"), action: "Go to line" },
      ],
    },
    {
      title: "Formatting",
      shortcuts: [
        { keys: m("B"), action: "Bold" },
        { keys: m("I"), action: "Italic" },
        { keys: m(shift, "X"), action: "Strikethrough" },
        { keys: m("E"), action: "Inline code" },
        { keys: m("K"), action: "Link" },
        { keys: m(shift, "8"), action: "Bullet list" },
        { keys: m(shift, "7"), action: "Numbered list" },
        { keys: m(shift, "."), action: "Quote" },
        { keys: m(shift, "C"), action: "Code block" },
        { keys: "Tab", action: "Indent" },
        { keys: join(shift, "Tab"), action: "Outdent" },
        { keys: m("/"), action: "Toggle comment" },
      ],
    },
    {
      title: "View",
      shortcuts: [
        { keys: m("1"), action: "Editor only" },
        { keys: m("2"), action: "Editor and preview" },
        { keys: m("3"), action: "Preview only" },
        { keys: m(shift, "E"), action: "Files" },
        { keys: m(shift, "O"), action: "Outline" },
        { keys: m("\\"), action: "Toggle sidebar" },
        { keys: m("="), action: "Zoom in" },
        { keys: m("−"), action: "Zoom out" },
        { keys: m("0"), action: "Actual size" },
        { keys: m(","), action: "Settings" },
        { keys: "F1", action: "Keyboard shortcuts" },
      ],
    },
  ];
}
