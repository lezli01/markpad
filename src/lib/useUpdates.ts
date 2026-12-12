// Connects the update rules in lib/updates.ts to the real updater and to React.
// This is the only module that imports @tauri-apps/plugin-updater.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BundleType, getBundleType } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import {
  getSkippedUpdate,
  getUpdateCheck,
  setSkippedUpdate,
  setUpdateCheck,
} from "./preferences";
import {
  canInterrupt,
  UpdateController,
  type UpdateHandle,
  type UpdateState,
} from "./updates";

const CHECK_TIMEOUT_MS = 30_000;
const PAUSE_POLL_MS = 500;

async function findUpdate(): Promise<UpdateHandle | null> {
  const update = await check({ timeout: CHECK_TIMEOUT_MS });
  if (update === null) return null;
  return {
    version: update.version,
    download: (onProgress) => {
      let received = 0;
      let total: number | null = null;
      return update.download((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? null;
        } else if (event.event === "Progress") {
          received += event.data.chunkLength;
        }
        onProgress(received, total);
      });
    },
    install: () => update.install(),
    close: () => update.close(),
  };
}

export type Updates = {
  state: UpdateState;
  /** The version to show in the offer dialog, or null while it stays closed. */
  offeredVersion: string | null;
  /** False when this copy has to be updated by hand from the release page. */
  canInstall: boolean;
  autoCheck: boolean;
  setAutoCheck: (on: boolean) => void;
  checkNow: () => void;
  download: () => void;
  cancelDownload: () => void;
  install: () => void;
  retry: () => void;
  later: () => void;
  skip: () => void;
};

/** `flushSession` must store every unsaved draft, or reject. */
export function useUpdates(flushSession: () => Promise<void>): Updates {
  const [controller] = useState(
    () =>
      new UpdateController({
        check: findUpdate,
        relaunch: () => invoke<void>("restart_app"),
        isAutoCheckOn: getUpdateCheck,
        getSkipped: getSkippedUpdate,
        setSkipped: setSkippedUpdate,
      }),
  );
  useEffect(() => {
    controller.setFlushSession(flushSession);
  }, [controller, flushSession]);
  const { state, offer } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );

  useEffect(() => {
    if (import.meta.env.DEV) return;
    return controller.start();
  }, [controller]);

  // An automatic offer waits until the user is neither typing nor answering
  // another dialog.
  const lastKeyAtRef = useRef(0);
  useEffect(() => {
    const onKey = () => {
      lastKeyAtRef.current = Date.now();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const [settledState, setSettledState] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (offer !== "auto") return;
    const poll = setInterval(() => {
      const dialogOpen = document.querySelector("dialog[open]") !== null;
      if (!canInterrupt(Date.now(), lastKeyAtRef.current, dialogOpen)) return;
      clearInterval(poll);
      setSettledState(state);
    }, PAUSE_POLL_MS);
    return () => clearInterval(poll);
  }, [offer, state]);

  // The updater installs rpm packages with `rpm -U`, which refuses MarkPad's
  // unsigned ones on current Fedora.
  const [canInstall, setCanInstall] = useState(true);
  useEffect(() => {
    getBundleType().then(
      (type) => setCanInstall(type !== BundleType.Rpm),
      () => {},
    );
  }, []);

  const [autoCheck, setAutoCheckState] = useState(getUpdateCheck);

  const showOffer =
    offer === "manual" || (offer === "auto" && settledState === state);

  return {
    state,
    offeredVersion:
      showOffer && state.phase === "available" ? state.version : null,
    canInstall,
    autoCheck,
    setAutoCheck: (on) => {
      setUpdateCheck(on);
      setAutoCheckState(on);
    },
    checkNow: () => void controller.checkNow(),
    download: () => void controller.download(),
    cancelDownload: controller.cancelDownload,
    install: () => void controller.install(),
    retry: () => void controller.retry(),
    later: controller.later,
    skip: controller.skip,
  };
}
