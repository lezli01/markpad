import { describe, expect, it } from "vitest";
import { resolveImageSrc } from "./previewImages";

const opts = { allowRemote: true, toFileUrl: (p: string) => `asset:${p}` };

describe("resolveImageSrc", () => {
  it("resolves relative paths against the document's folder", () => {
    expect(resolveImageSrc("img/a%20b.png", "/notes/doc.md", opts)).toBe("asset:/notes/img/a b.png");
    expect(resolveImageSrc("../x.png?v=2", "/notes/sub/doc.md", opts)).toBe("asset:/notes/x.png");
    expect(resolveImageSrc("a.png", "C:\\notes\\doc.md", opts)).toBe("asset:C:\\notes\\a.png");
  });

  it("loads absolute and file: paths directly", () => {
    expect(resolveImageSrc("/tmp/a.png", null, opts)).toBe("asset:/tmp/a.png");
    expect(resolveImageSrc("file:///C:/a.png", null, opts)).toBe("asset:C:/a.png");
  });

  it("has nowhere to resolve a relative image in an untitled draft", () => {
    expect(resolveImageSrc("a.png", null, opts)).toBeNull();
  });

  it("loads remote images only when allowed", () => {
    expect(resolveImageSrc("https://x.test/a.png", null, opts)).toBe("https://x.test/a.png");
    expect(resolveImageSrc("https://x.test/a.png", null, { ...opts, allowRemote: false })).toBeNull();
  });

  it("keeps inline data images and drops other schemes", () => {
    expect(resolveImageSrc("data:image/png;base64,AA", null, opts)).toBe("data:image/png;base64,AA");
    expect(resolveImageSrc("javascript:alert(1)", null, opts)).toBeNull();
    expect(resolveImageSrc("file://server/share/a.png", null, opts)).toBeNull();
  });
});
