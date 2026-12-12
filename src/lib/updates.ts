// The rules of updating: when to look, what to offer, and the order things must
// happen in so a restart never costs the user unsaved work. No Tauri or React
// here; lib/useUpdates.ts plugs in the real updater (specs/009-auto-update).

export const FIRST_CHECK_DELAY_MS = 10_000;
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Timers stop while the computer sleeps, so "is a day up?" is asked of the clock
// at this pace rather than trusted to one long timer.
const TICK_MS = 15 * 60 * 1000;
export const TYPING_PAUSE_MS = 3_000;

const RELEASES_URL = "https://github.com/lezli01/markpad/releases";

/** One available update, as handed out by the updater plugin. */
export type UpdateHandle = {
  version: string;
  download(
    onProgress: (received: number, total: number | null) => void,
  ): Promise<void>;
  /** On Windows this exits the app and does not return. */
  install(): Promise<void>;
  close(): Promise<void>;
};

export type UpdateDeps = {
  check(): Promise<UpdateHandle | null>;
  relaunch(): Promise<void>;
  isAutoCheckOn(): boolean;
  getSkipped(): string | null;
  setSkipped(version: string): void;
};

export type UpdateState =
  | { phase: "idle" | "checking" | "up-to-date" }
  | { phase: "available" | "ready" | "installing"; version: string }
  | {
      phase: "downloading";
      version: string;
      received: number;
      total: number | null;
    }
  | {
      phase: "error";
      step: "check" | "download" | "install";
      version: string | null;
      message: string;
    };

export type UpdateSnapshot = {
  state: UpdateState;
  /** Set while the dialog should be shown: "auto" waits for a typing pause,
      "manual" answers a click and opens at once. */
  offer: "auto" | "manual" | null;
};

export function releaseUrl(version: string | null): string {
  return version === null
    ? `${RELEASES_URL}/latest`
    : `${RELEASES_URL}/tag/v${version}`;
}

/** Whether an automatic offer may open without interrupting the user. */
export function canInterrupt(
  now: number,
  lastKeyAt: number,
  dialogOpen: boolean,
): boolean {
  return !dialogOpen && now - lastKeyAt >= TYPING_PAUSE_MS;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function release(handle: UpdateHandle | null): void {
  void handle?.close().catch(() => {});
}

export class UpdateController {
  private snapshot: UpdateSnapshot = { state: { phase: "idle" }, offer: null };
  private listeners = new Set<() => void>();
  private handle: UpdateHandle | null = null;
  private checking = false;
  private manualCheck = false;
  private downloadSeq = 0;
  private installed = false;
  private lastCheckAt: number | null = null;
  private readonly deps: UpdateDeps;
  private flushSession: () => Promise<void> = () =>
    Promise.reject(new Error("Session is not ready."));

  constructor(deps: UpdateDeps) {
    this.deps = deps;
  }

  getSnapshot = (): UpdateSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Sets how to write every unsaved draft. It must reject if that fails. */
  setFlushSession(flush: () => Promise<void>): void {
    this.flushSession = flush;
  }

  /** Starts the automatic checks; returns a function that stops them. */
  start(): () => void {
    const tick = () => {
      if (!this.deps.isAutoCheckOn()) return;
      if (
        this.lastCheckAt !== null &&
        Date.now() - this.lastCheckAt < CHECK_INTERVAL_MS
      ) {
        return;
      }
      void this.check(false);
    };
    const first = setTimeout(tick, FIRST_CHECK_DELAY_MS);
    const repeat = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(repeat);
    };
  }

  checkNow = (): Promise<void> => this.check(true);

  /** Past the offer: a check must not replace the update being worked on. */
  private isUpdating(): boolean {
    const { phase } = this.snapshot.state;
    return (
      phase === "downloading" ||
      phase === "ready" ||
      phase === "installing" ||
      this.installed
    );
  }

  private async check(manual: boolean): Promise<void> {
    if (this.isUpdating()) return;
    if (manual) {
      this.manualCheck = true;
      this.set({ phase: "checking" });
    }
    // A click during an automatic check adopts it rather than starting another.
    if (this.checking) return;

    this.checking = true;
    this.lastCheckAt = Date.now();
    let found: UpdateHandle | null = null;
    let failure: unknown = null;
    try {
      found = await this.deps.check();
    } catch (err) {
      failure = err ?? new Error("Unknown error");
    }
    this.checking = false;
    const asked = this.manualCheck;
    this.manualCheck = false;

    // The user may have started a known update while an automatic check ran.
    if (this.isUpdating()) {
      release(found);
      return;
    }

    if (failure !== null) {
      if (asked) this.fail("check", null, failure);
      return;
    }
    if (this.handle !== found) release(this.handle);
    this.handle = found;

    if (found === null) {
      this.set({ phase: asked ? "up-to-date" : "idle" });
    } else if (!asked && this.deps.getSkipped() === found.version) {
      this.set({ phase: "idle" });
    } else {
      this.set(
        { phase: "available", version: found.version },
        asked ? "manual" : "auto",
      );
    }
  }

  later = (): void => {
    this.set(this.snapshot.state);
  };

  skip = (): void => {
    const { state } = this.snapshot;
    if (state.phase !== "available") return;
    this.deps.setSkipped(state.version);
    this.set({ phase: "idle" });
  };

  download = async (): Promise<void> => {
    const { state } = this.snapshot;
    const canStart =
      state.phase === "available" ||
      (state.phase === "error" && state.step === "download");
    if (!canStart || state.version === null) return;

    const seq = ++this.downloadSeq;
    const isCurrent = () => seq === this.downloadSeq;
    let version = state.version;
    let handle = this.handle;
    this.set({ phase: "downloading", version, received: 0, total: null });
    try {
      if (handle === null) {
        // Cancelling gave the previous handle away; ask for a fresh one.
        handle = await this.deps.check();
        if (!isCurrent()) {
          release(handle);
          return;
        }
        if (handle === null) {
          this.set({ phase: "up-to-date" });
          return;
        }
        this.handle = handle;
        version = handle.version;
      }
      await handle.download((received, total) => {
        if (!isCurrent()) return;
        this.set({ phase: "downloading", version, received, total });
      });
      if (isCurrent()) this.set({ phase: "ready", version });
      else release(handle);
    } catch (err) {
      if (isCurrent()) this.fail("download", version, err);
      else release(handle);
    }
  };

  /**
   * The updater cannot abort a transfer. Cancelling disowns it instead: the
   * download above releases the bytes when it ends, so they can't be installed.
   */
  cancelDownload = (): void => {
    const { state } = this.snapshot;
    if (state.phase !== "downloading") return;
    this.downloadSeq++;
    this.handle = null;
    this.set({ phase: "available", version: state.version });
  };

  install = async (): Promise<void> => {
    const { state } = this.snapshot;
    const canStart =
      state.phase === "ready" ||
      (state.phase === "error" && state.step === "install");
    if (!canStart || state.version === null || this.handle === null) return;

    const { version } = state;
    this.set({ phase: "installing", version });
    try {
      // Before installing, because Windows exits inside install().
      await this.flushSession();
      if (!this.installed) {
        await this.handle.install();
        this.installed = true;
        // Again, for anything typed while the installer or its password prompt ran.
        await this.flushSession();
      }
      await this.deps.relaunch();
    } catch (err) {
      this.fail("install", version, err);
    }
  };

  retry = (): Promise<void> => {
    const { state } = this.snapshot;
    if (state.phase !== "error") return Promise.resolve();
    if (state.step === "check") return this.checkNow();
    return state.step === "download" ? this.download() : this.install();
  };

  private fail(
    step: "check" | "download" | "install",
    version: string | null,
    err: unknown,
  ): void {
    console.warn(`Update ${step} failed:`, err);
    this.set({ phase: "error", step, version, message: describe(err) });
  }

  private set(state: UpdateState, offer: UpdateSnapshot["offer"] = null): void {
    this.snapshot = { state, offer };
    for (const listener of this.listeners) listener();
  }
}
