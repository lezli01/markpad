import { describe, expect, it } from "vitest";
import {
  countWorkspaceSearchMatches,
  DEFAULT_WORKSPACE_SEARCH_SCOPE,
  isWorkspaceSearchShortcut,
  replaceInText,
  searchOpenFiles,
  type WorkspaceSearchFile,
} from "./workspaceSearch";

const event = (overrides: Partial<KeyboardEvent> = {}) =>
  ({
    key: "f",
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  }) as KeyboardEvent;

describe("workspace search shortcut", () => {
  it("defaults global search to the open files scope", () => {
    expect(DEFAULT_WORKSPACE_SEARCH_SCOPE).toBe("openFiles");
  });

  it("accepts Ctrl+Shift+F and Command+Shift+F", () => {
    expect(
      isWorkspaceSearchShortcut(event({ ctrlKey: true, shiftKey: true })),
    ).toBe(true);
    expect(
      isWorkspaceSearchShortcut(event({ metaKey: true, shiftKey: true })),
    ).toBe(true);
  });

  it("leaves document-search and modified chords alone", () => {
    expect(isWorkspaceSearchShortcut(event({ ctrlKey: true }))).toBe(false);
    expect(
      isWorkspaceSearchShortcut(
        event({ ctrlKey: true, shiftKey: true, altKey: true }),
      ),
    ).toBe(false);
    expect(
      isWorkspaceSearchShortcut(
        event({ ctrlKey: true, shiftKey: true, key: "s" }),
      ),
    ).toBe(false);
  });
});

describe("workspace search result count", () => {
  it("counts matching lines across grouped files", () => {
    const files: WorkspaceSearchFile[] = [
      {
        name: "one.md",
        path: "/notes/one.md",
        relativePath: "one.md",
        matches: [
          { lineNumber: 1, preview: "first" },
          { lineNumber: 8, preview: "second" },
        ],
      },
      {
        name: "two.yaml",
        path: "/notes/two.yaml",
        relativePath: "two.yaml",
        matches: [{ lineNumber: 4, preview: "third" }],
      },
    ];

    expect(countWorkspaceSearchMatches(files)).toBe(3);
  });
});

describe("open file search", () => {
  it("searches live file contents case-insensitively and groups matching lines", () => {
    const files = searchOpenFiles(
      [
        {
          itemId: "item-1",
          name: "notes.md",
          path: "/notes/notes.md",
          content: "First Needle\nno match\nsecond needle",
        },
        {
          itemId: "item-2",
          name: "Untitled-1",
          path: null,
          content: "NEEDLE in an unsaved draft",
        },
        {
          itemId: "item-3",
          name: "other.json",
          path: "/notes/other.json",
          content: '{"key": "different"}',
        },
      ],
      " needle ",
    );

    expect(files).toHaveLength(2);
    expect(files[0]).toMatchObject({
      itemId: "item-1",
      path: "/notes/notes.md",
      relativePath: "/notes/notes.md",
    });
    expect(files[0].matches.map((match) => match.lineNumber)).toEqual([1, 3]);
    expect(files[1]).toMatchObject({
      itemId: "item-2",
      path: null,
      relativePath: "Unsaved draft",
    });
  });

  it("returns no results for a blank query", () => {
    expect(
      searchOpenFiles(
        [
          {
            itemId: "item-1",
            name: "notes.md",
            path: "/notes/notes.md",
            content: "anything",
          },
        ],
        "   ",
      ),
    ).toEqual([]);
  });
});

describe("search options across files", () => {
  const base = { matchCase: false, wholeWord: false, regexp: false };
  const sources = [{ itemId: "a", name: "a.md", path: "/a.md", content: "Cat\ncategory\nnothing" }];

  it("applies match options to open files", () => {
    expect(searchOpenFiles(sources, "cat")[0].matches).toHaveLength(2);
    expect(searchOpenFiles(sources, "Cat", { ...base, matchCase: true })[0].matches).toHaveLength(1);
    expect(searchOpenFiles(sources, "cat", { ...base, wholeWord: true })[0].matches).toHaveLength(1);
    expect(searchOpenFiles(sources, "^c.t$", { ...base, regexp: true })[0].matches).toHaveLength(1);
    expect(searchOpenFiles(sources, "(", { ...base, regexp: true })).toHaveLength(0);
  });

  it("replaces like the find bar", () => {
    expect(replaceInText("a cat, a Cat", "cat", base, "dog")).toEqual({ text: "a dog, a dog", count: 2 });
    expect(replaceInText("x-1 y-2", "(\\w)-(\\d)", { ...base, regexp: true }, "$2$1 $$ $&")).toEqual({
      text: "1x $ x-1 2y $ y-2",
      count: 2,
    });
    expect(replaceInText("cost $5", "$5", base, "$6")).toEqual({ text: "cost $6", count: 1 });
    expect(replaceInText("aa", "x*", { ...base, regexp: true }, "-")).toEqual({ text: "aa", count: 0 });
  });
});
