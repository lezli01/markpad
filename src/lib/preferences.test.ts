import { beforeEach, describe, expect, it } from "vitest";
import {
  clampSplitRatio,
  getSplitRatio,
  getThemeChoice,
  getZoom,
  setSplitRatio,
  setThemeChoice,
  setZoom,
  stepZoom,
} from "./preferences";

beforeEach(() => window.localStorage.clear());

describe("zoom", () => {
  it("steps through the levels and stops at the ends", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.5, -1)).toBe(0.5);
    expect(stepZoom(1.03, 1)).toBe(1);
  });

  it("persists only known levels", () => {
    expect(getZoom()).toBe(1);
    setZoom(1.25);
    expect(getZoom()).toBe(1.25);
    window.localStorage.setItem("markpad.zoom", "7");
    expect(getZoom()).toBe(1);
  });
});

describe("theme choice", () => {
  it("defaults to the system theme and can return to it", () => {
    expect(getThemeChoice()).toBe("system");
    setThemeChoice("dark");
    expect(getThemeChoice()).toBe("dark");
    setThemeChoice("system");
    expect(getThemeChoice()).toBe("system");
  });
});

describe("split ratio", () => {
  it("is clamped and persisted", () => {
    expect(getSplitRatio()).toBe(0.5);
    expect(clampSplitRatio(0.05)).toBe(0.2);
    expect(clampSplitRatio(Number.NaN)).toBe(0.5);
    setSplitRatio(0.95);
    expect(getSplitRatio()).toBe(0.8);
  });
});
