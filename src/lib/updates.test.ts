import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  canInterrupt,
  CHECK_INTERVAL_MS,
  FIRST_CHECK_DELAY_MS,
  releaseUrl,
  TYPING_PAUSE_MS,
  UpdateController,
  type UpdateDeps,
  type UpdateHandle,
} from "./updates";

function makeHandle(version = "0.15.0") {
  return {
    version,
    download: vi.fn<UpdateHandle["download"]>().mockResolvedValue(),
    install: vi.fn<UpdateHandle["install"]>().mockResolvedValue(),
    close: vi.fn<UpdateHandle["close"]>().mockResolvedValue(),
  };
}

function setup(found: UpdateHandle | null = makeHandle()) {
  let skipped: string | null = null;
  const deps = {
    check: vi.fn<UpdateDeps["check"]>().mockResolvedValue(found),
    flushSession: vi.fn<() => Promise<void>>().mockResolvedValue(),
    relaunch: vi.fn<UpdateDeps["relaunch"]>().mockResolvedValue(),
    isAutoCheckOn: vi.fn<UpdateDeps["isAutoCheckOn"]>().mockReturnValue(true),
    getSkipped: () => skipped,
    setSkipped: (version: string) => {
      skipped = version;
    },
  };
  const controller = new UpdateController(deps);
  controller.setFlushSession(deps.flushSession);
  return { deps, controller };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("automatic checks", () => {
  it("checks shortly after launch, then once a day", async () => {
    const { deps, controller } = setup(null);
    const stop = controller.start();
    expect(deps.check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    expect(deps.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS / 2);
    expect(deps.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS / 2 + 60 * 60 * 1000);
    expect(deps.check).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2);
    expect(deps.check).toHaveBeenCalledTimes(2);
  });

  it("makes no request while switched off, but Check now still works", async () => {
    const { deps, controller } = setup();
    deps.isAutoCheckOn.mockReturnValue(false);
    controller.start();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2);
    expect(deps.check).not.toHaveBeenCalled();
    await controller.checkNow();
    expect(controller.getSnapshot().offer).toBe("manual");
  });

  it("offers what it finds, and fails silently", async () => {
    const { deps, controller } = setup();
    deps.check.mockRejectedValueOnce(new Error("offline"));
    controller.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    expect(controller.getSnapshot().state).toEqual({ phase: "idle" });
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS + 60 * 60 * 1000);
    expect(controller.getSnapshot()).toEqual({
      state: { phase: "available", version: "0.15.0" },
      offer: "auto",
    });
  });

  it("offers again a day after Later", async () => {
    const { controller } = setup();
    controller.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    controller.later();
    expect(controller.getSnapshot().offer).toBeNull();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS + 60 * 60 * 1000);
    expect(controller.getSnapshot().offer).toBe("auto");
  });

  it("stays quiet about a skipped version until a newer one ships", async () => {
    const { deps, controller } = setup();
    controller.start();
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    controller.skip();
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS + 60 * 60 * 1000);
    expect(deps.check).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().offer).toBeNull();
    deps.check.mockResolvedValue(makeHandle("0.16.0"));
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS + 60 * 60 * 1000);
    expect(controller.getSnapshot().offer).toBe("auto");
  });
});

describe("Check now", () => {
  it("offers a skipped version", async () => {
    const { deps, controller } = setup();
    deps.setSkipped("0.15.0");
    await controller.checkNow();
    expect(controller.getSnapshot().offer).toBe("manual");
  });

  it("says when there is nothing newer, and shows failures", async () => {
    const { deps, controller } = setup(null);
    await controller.checkNow();
    expect(controller.getSnapshot().state.phase).toBe("up-to-date");
    deps.check.mockRejectedValueOnce(new Error("offline"));
    await controller.checkNow();
    expect(controller.getSnapshot().state).toMatchObject({
      phase: "error",
      step: "check",
      message: "offline",
    });
  });

  it("adopts an automatic check already under way", async () => {
    const { deps, controller } = setup();
    controller.start();
    const gate = deferred();
    deps.check.mockImplementationOnce(() => gate.promise.then(() => null));
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    await controller.checkNow();
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.check).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().state.phase).toBe("up-to-date");
  });
});

describe("downloading", () => {
  it("never starts without a click, and reports progress", async () => {
    const handle = makeHandle();
    const { controller } = setup(handle);
    await controller.checkNow();
    expect(handle.download).not.toHaveBeenCalled();
    const gate = deferred();
    handle.download.mockImplementation((onProgress) => {
      onProgress(50, 200);
      return gate.promise;
    });
    const done = controller.download();
    expect(controller.getSnapshot().state).toEqual({
      phase: "downloading",
      version: "0.15.0",
      received: 50,
      total: 200,
    });
    gate.resolve();
    await done;
    expect(controller.getSnapshot().state.phase).toBe("ready");
    expect(handle.install).not.toHaveBeenCalled();
  });

  it("discards a cancelled download and can start over", async () => {
    const first = makeHandle();
    const second = makeHandle();
    const { deps, controller } = setup(first);
    await controller.checkNow();
    const gate = deferred();
    first.download.mockReturnValue(gate.promise);
    const cancelled = controller.download();
    controller.cancelDownload();
    expect(controller.getSnapshot().state.phase).toBe("available");

    deps.check.mockResolvedValue(second);
    await controller.download();
    expect(controller.getSnapshot().state.phase).toBe("ready");

    gate.resolve();
    await cancelled;
    expect(first.close).toHaveBeenCalled();
    expect(second.close).not.toHaveBeenCalled();
    await controller.install();
    expect(first.install).not.toHaveBeenCalled();
    expect(second.install).toHaveBeenCalledTimes(1);
  });

  it("can retry after a failure", async () => {
    const handle = makeHandle();
    const { controller } = setup(handle);
    await controller.checkNow();
    handle.download.mockRejectedValueOnce(new Error("bad signature"));
    await controller.download();
    expect(controller.getSnapshot().state).toMatchObject({
      phase: "error",
      step: "download",
    });
    await controller.install();
    expect(handle.install).not.toHaveBeenCalled();
    await controller.retry();
    expect(controller.getSnapshot().state.phase).toBe("ready");
  });
});

describe("restarting to update", () => {
  async function ready() {
    const handle = makeHandle();
    const { deps, controller } = setup(handle);
    await controller.checkNow();
    await controller.download();
    return { handle, deps, controller };
  }

  it("stores drafts before installing and again before relaunching", async () => {
    const { handle, deps, controller } = await ready();
    const order: string[] = [];
    deps.flushSession.mockImplementation(async () => void order.push("flush"));
    handle.install.mockImplementation(async () => void order.push("install"));
    deps.relaunch.mockImplementation(async () => void order.push("relaunch"));
    await controller.install();
    expect(order).toEqual(["flush", "install", "flush", "relaunch"]);
  });

  it("installs nothing when drafts cannot be stored", async () => {
    const { handle, deps, controller } = await ready();
    deps.flushSession.mockRejectedValueOnce(new Error("disk full"));
    await controller.install();
    expect(handle.install).not.toHaveBeenCalled();
    expect(deps.relaunch).not.toHaveBeenCalled();
    expect(controller.getSnapshot().state).toMatchObject({
      phase: "error",
      step: "install",
      message: "disk full",
    });
    await controller.retry();
    expect(deps.relaunch).toHaveBeenCalledTimes(1);
  });

  it("does not install twice when only the relaunch failed", async () => {
    const { handle, deps, controller } = await ready();
    deps.relaunch.mockRejectedValueOnce(new Error("no"));
    await controller.install();
    await controller.retry();
    expect(handle.install).toHaveBeenCalledTimes(1);
    expect(deps.relaunch).toHaveBeenCalledTimes(2);
  });
});

describe("canInterrupt", () => {
  it("waits for a typing pause and for other dialogs", () => {
    expect(canInterrupt(10_000, 10_000 - TYPING_PAUSE_MS, false)).toBe(true);
    expect(canInterrupt(10_000, 10_001 - TYPING_PAUSE_MS, false)).toBe(false);
    expect(canInterrupt(10_000, 0, true)).toBe(false);
  });
});

describe("releaseUrl", () => {
  it("points at the version's release, or the latest one", () => {
    expect(releaseUrl("0.15.0")).toMatch(/\/releases\/tag\/v0\.15\.0$/);
    expect(releaseUrl(null)).toMatch(/\/releases\/latest$/);
  });
});
