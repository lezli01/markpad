import { describe, expect, it } from "vitest";
import { basename, dirname, isImagePath, joinName, linkDestination, relativeTo } from "./paths";

describe("paths", () => {
  it("splits and joins in the path's own style", () => {
    expect(basename("C:\\notes\\a.md")).toBe("a.md");
    expect(dirname("/notes/a.md")).toBe("/notes");
    expect(dirname("/a.md")).toBe("/");
    expect(dirname("C:\\notes\\a.md")).toBe("C:\\notes");
    expect(joinName("/notes", "b.md")).toBe("/notes/b.md");
    expect(joinName("C:\\notes", "b.md")).toBe("C:\\notes\\b.md");
  });

  it("makes a target relative to a document's folder", () => {
    expect(relativeTo("/notes/doc.md", "/notes/img/a.png")).toBe("img/a.png");
    expect(relativeTo("/notes/sub/doc.md", "/notes/a.png")).toBe("../a.png");
    expect(relativeTo("/notes/doc.md", "/other/a.png")).toBe("../other/a.png");
    expect(relativeTo("C:\\notes\\doc.md", "c:\\notes\\a.png")).toBe("a.png");
    expect(relativeTo("C:\\notes\\doc.md", "D:\\a.png")).toBeNull();
  });

  it("wraps destinations that would break a link", () => {
    expect(linkDestination("img/a.png")).toBe("img/a.png");
    expect(linkDestination("my shot (1).png")).toBe("<my shot (1).png>");
  });

  it("recognises images by extension", () => {
    expect(isImagePath("/a/B.PNG")).toBe(true);
    expect(isImagePath("/a/b.md")).toBe(false);
  });
});
