# Implementation Plan: Automatic Update Check and In-App Update

**Branch**: `feat/auto-update` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md) | **Issue**: #198

## Summary

`tauri-plugin-updater` does the checking, signature verification, and
installation. MarkPad adds a small TypeScript module for the rules (when to
check, what was skipped, what state we are in), a dialog, a toolbar popover, and
one Rust command to restart. The release workflow signs bundles and publishes
`latest.json`.

## Findings that shape the design

Read from the updater (`v2` branch), tauri-action v1.0.0, Tauri 2.12.5, and
single-instance 2.5.4 sources.

1. **The updater has no way to abort a download.** Cancel therefore resets the UI
   at once and discards the bytes when the download ends. Download and install are
   separate calls, so a cancelled update can never install. The remaining bytes
   are still transferred.
2. **Restart has to go through Tauri's exit event.** The single-instance lock is
   released on `RunEvent::Exit`. `AppHandle::restart()` skips that event when
   called on the main thread, so the new process could find the old one, hand over
   to it, and quit. `AppHandle::request_restart()` always requests a normal exit.
   A one-line command calling it replaces `tauri-plugin-process`.
3. **Windows exits inside `install()`**, after starting the installer, which
   relaunches the app. Anything that must be saved has to be saved before it.
4. **`createUpdaterArtifacts` needs the private key at build time.** Setting it in
   `tauri.conf.json` would break `tauri build` for contributors, so only the
   release workflow turns it on.
5. **Release jobs share one `latest.json`.** Each platform job downloads, deletes,
   and re-uploads it. Two jobs finishing together could lose entries, so a final
   job checks that every expected entry is present.
6. **tauri-action writes per-installer entries** (`linux-x86_64-deb`,
   `windows-x86_64-nsis`, and so on), and the updater looks those up first, so each
   install gets its own format.

## Design

### Rust (`src-tauri/`)

- Add `tauri-plugin-updater` and register it in `lib.rs`.
- Add `restart_app`, which calls `app.request_restart()`.
- `tauri.conf.json`: add `plugins.updater` with the public key and
  `https://github.com/lezli01/markpad/releases/latest/download/latest.json`.
- `capabilities/default.json`: add `updater:allow-check`,
  `updater:allow-download`, and `updater:allow-install`. Leave out the combined
  download-and-install permission, which we don't use.

### Frontend (`src/`)

- `lib/updates.ts`: the only importer of the updater plugin. Holds the state type
  and the pure rules, such as whether to offer a version and when to show it.

  ```text
  idle -> checking -> up-to-date | available | error
  available -> downloading -> ready -> installing
  downloading -> available (cancel) | error
  installing -> error
  ```

- `lib/useUpdates.ts`: hook that runs the timers and plugin calls, so `App.tsx`
  only wires it up. Each download gets an id; results from a cancelled one are
  closed and ignored.
- `lib/preferences.ts`: automatic-check switch (default on) and skipped version.
- `lib/session.ts`: add a variant of `saveSession` that throws. The debounced save
  keeps its current behaviour.
- `App.tsx`: move building the session record out of the debounced effect so the
  restart path can share it.
- `components/UpdateDialog.tsx`: native `<dialog>`, styled like `ConfirmDialog`.
  Escape means Later.
- `components/UpdatePopover.tsx`: version, Check now, switch, progress, Cancel,
  Restart to update, and errors with Retry. Opened from a new `Toolbar` icon.

**Timing**: first check 10 seconds after launch, then every 24 hours. The dialog
waits for 3 seconds without typing and for other dialogs to close.

**Restart to update**: save the session, stop on failure, `install()`, then
`restart_app` (macOS and Linux; Windows has already exited).

### Release workflow

- Pass `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`,
  enable `createUpdaterArtifacts` with a `--config` override, and set
  `uploadUpdaterJson: true`. Keep `releaseId`, so release-please still owns the
  release text.
- Add a job after the matrix that fails if `latest.json` lacks the app version or
  an entry for macOS (both architectures), NSIS, msi, AppImage, deb, or rpm.

## Commits

1. `build(updater)`: plugin, config, capabilities, and restart command
2. `feat(updates)`: update rules and preferences, with tests
3. `feat(updates)`: session save that reports failure, with tests
4. `feat(updates)`: hook, dialog, popover, and toolbar icon
5. `ci(release)`: signing, `latest.json`, and its check
6. `docs`: README, `SECURITY.md`, and architecture notes

## Changes after testing

- **rpm is notify-only.** The updater runs `rpm -U`. Current Fedora (rpm 6) refuses
  unsigned packages; Fedora 42 accepted them. Signing would not be enough, because
  each user would have to import the key first. `useUpdates` detects an rpm install
  and the buttons open the release page instead. `latest.json` keeps its rpm entry,
  which the check needs.

## Testing

**Unit (vitest)**: skip and later rules, newer-than-skipped, Check now ignoring a
skip, switch off means no request, dialog delay, cancelled download discarded,
failed session save blocks install, and preference defaults.

**Real updates, before merge**: a temporary workflow on this branch builds an old
and a new version for every platform using a throwaway key and a test endpoint.
The workflow is removed before merge. For each of the six formats:

- update with an edited file and an untitled draft open, and confirm both return
- confirm the relaunched app is the new version and a single running instance
- decline the password prompt (deb) and confirm the old version still works

Once per operating system: reject a bundle signed with the wrong key, and run a
check while offline.

This needs access to a Mac, a Windows machine, and Debian- and Fedora-style Linux
machines; virtual machines are fine.

## Maintainer steps

Needed before commit 1 is final, because the public key is committed. Run these
yourself; the private key and password must never enter the repository or a chat.

```sh
npm run tauri signer generate -- -w ~/.tauri/markpad.key
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/markpad.key
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
```

Back up the key file and its password, then share only `~/.tauri/markpad.key.pub`.

## Risks

- **A broken updater can only be fixed by another manual update.** The real update
  tests are therefore a merge requirement.
- **Unsigned apps** may behave differently after an in-place update, especially on
  macOS. Covered by the same tests.
- **The window after a release is published** has no complete `latest.json`.
  Automatic checks stay silent and retry later.
