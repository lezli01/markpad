import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { saveSession, writeSession, type SessionRecord } from "./session";

const record = (active_index: number): SessionRecord => ({
  version: 2,
  items: [],
  active_index,
});

beforeEach(() => {
  invoke.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("writeSession", () => {
  it("reports a failed write, which saveSession swallows", async () => {
    invoke.mockRejectedValue("disk full");
    await expect(writeSession(record(0))).rejects.toBe("disk full");
    await expect(saveSession(record(0))).resolves.toBeUndefined();
  });

  it("runs writes one at a time, in order, and survives a failure", async () => {
    let finishFirst!: (err: Error) => void;
    invoke.mockImplementationOnce(
      () => new Promise((_, reject) => (finishFirst = reject)),
    );
    invoke.mockResolvedValue(undefined);
    const first = saveSession(record(0));
    const second = writeSession(record(1));
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    finishFirst(new Error("busy"));
    await Promise.all([first, second]);
    expect(invoke.mock.calls.map(([, args]) => args.record.active_index)).toEqual(
      [0, 1],
    );
  });
});
