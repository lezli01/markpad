# Feature Specification: Automatic Update Check and In-App Update

**Feature Branch**: `feat/auto-update`

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Add a feature that automatically checks if there is
a newer version and offers updating to it automatically."

## Overview

MarkPad has no way to tell a user that a newer version exists. Updating means
noticing a release on GitHub, downloading the right file, and installing it by
hand. This feature checks for a newer version in the background, offers it, and,
only after the user agrees, downloads, installs, and relaunches.

It uses Tauri's official updater, which reads a signed `latest.json` from
MarkPad's GitHub Releases. There is no MarkPad server.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Update from inside the app (Priority: P1)

A user is writing when a newer version is found. Once they pause, a dialog names
the new version. They click **Update** and carry on writing while it downloads.
When it is ready, they click **Restart to update** in the toolbar popover.
MarkPad comes back on the new version with their documents and unsaved drafts.

**Independent Test**: Install an older build pointed at a test endpoint that
offers a newer one. Make unsaved edits to a file and an untitled draft, update,
and confirm the version changed and both edits are still there.

**Acceptance Scenarios**:

1. **Given** a newer version exists, **When** an automatic check finds it,
   **Then** a dialog names the version and offers Update, Later, Skip this
   version, and a What's new link to that version's GitHub release.
2. **Given** the user is typing or another dialog is open, **When** an update is
   found, **Then** the dialog waits until typing has paused for a few seconds and
   no other dialog is open.
3. **Given** the dialog opens, **When** it takes focus, **Then** Later is focused.
4. **Given** the user clicks Update, **When** the download starts, **Then** the
   dialog closes, the toolbar icon shows progress, and the popover offers Cancel.
5. **Given** the download is ready, **When** the user opens the popover, **Then**
   it offers Restart to update. No second dialog appears.
6. **Given** unsaved edits, **When** the user clicks Restart to update, **Then**
   the session is written before installation starts, files on disk are not
   changed by the restart, and the edits are restored after relaunch.
7. **Given** the session cannot be written, **When** the user clicks Restart to
   update, **Then** the restart is cancelled and an error explains why.
8. **Given** a finished download, **When** the user quits without restarting,
   **Then** nothing is installed and a later launch offers the update again.

---

### User Story 2 - Decline an update (Priority: P2)

**Acceptance Scenarios**:

1. **Given** the dialog, **When** the user chooses Later, **Then** it stays away
   until the next launch or daily check.
2. **Given** the dialog, **When** the user chooses Skip this version, **Then**
   automatic checks never offer that version again, including after a restart.
3. **Given** a skipped version, **When** a newer one ships, **Then** it is offered.

---

### User Story 3 - Control the check (Priority: P2)

A toolbar icon opens a popover with the current version, **Check now**, and an
automatic-check switch.

**Acceptance Scenarios**:

1. **Given** automatic checks are switched off, **When** MarkPad launches or stays
   open, **Then** it makes no update request, and the choice survives a restart.
2. **Given** automatic checks are off, **When** the user clicks Check now,
   **Then** the check still runs.
3. **Given** a skipped version, **When** the user clicks Check now, **Then** that
   version is offered.
4. **Given** no newer version, **When** the user clicks Check now, **Then** the
   popover says MarkPad is up to date.

---

### Edge Cases

- **Offline, or no usable `latest.json` yet.** A release is published before its
  bundles finish building, so the manifest may be missing or lack this platform.
  Automatic checks stay silent and the next one tries again.
- **Download or install fails, or the password prompt is declined.** The current
  version keeps working. The user sees an error with Retry and a release-page link.
- **App location is not writable** (for example, running from a mounted dmg).
  Handled as an install failure.
- **Invalid signature.** The update is never installed.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: MarkPad MUST check shortly after launch and every 24 hours while
  open, unless automatic checks are off. They MUST be on by default.
- **FR-002**: MarkPad MUST NOT download, install, or restart without a user click.
- **FR-003**: Update requests MUST NOT include document content, file names, or a
  user or install identifier.
- **FR-004**: Automatic check failures MUST be silent. User-started check,
  download, and install failures MUST show an error with Retry and a link to the
  release page.
- **FR-005**: Restart to update MUST flush the session immediately instead of
  relying on the debounced save, and MUST stop if the write fails. Today
  `saveSession` logs and swallows errors, so this path needs one that reports them.
- **FR-006**: Cancelling a download MUST guarantee that the update is not installed.
  The updater can't abort a transfer, so the rest may still download and is discarded.
- **FR-007**: The automatic-check switch and the skipped version MUST be stored
  through `src/lib/preferences.ts`.
- **FR-008**: Development builds MUST NOT check automatically.
- **FR-009**: In-app update MUST work for dmg, NSIS, msi, AppImage, and deb
  installs, each updating with its own format. deb may ask for an administrator
  password. rpm installs MUST get the same notice, with a button that opens the
  release page instead: the updater runs `rpm -U`, which refuses unsigned packages
  on current Fedora (rpm 6), and signing would still require each user to import
  a key.
- **FR-010**: The dialog, icon, and popover MUST be keyboard accessible, have
  accessible names, and be correct in light and dark themes.

### Release Pipeline

- **FR-011**: The release workflow MUST sign update bundles and upload
  `latest.json`, with entries for every format in FR-009. release-please MUST
  remain the sole owner of the release title and notes.
- **FR-012**: The signing key MUST be generated by the maintainer, protected by a
  password, stored as a GitHub Actions secret, and backed up offline. Only the
  public key is committed. Losing the key means existing installs can no longer
  be updated in-app.

### Dependencies

- `tauri-plugin-updater`: checks, verifies signatures, and installs per platform.
  Writing this ourselves would mean owning security-sensitive code.
- No plugin is needed to relaunch; Tauri's own restart request does it (see
  [plan.md](plan.md)).

### Documentation

- **FR-013**: The README privacy section MUST describe the check, that GitHub sees
  the user's IP address, and how to turn it off. `SECURITY.md` MUST name it as an
  allowed use of the network.
- **FR-014**: The README and release notes MUST say that installs up to 0.14.1
  need one last manual update.

### Out of scope

- Apple and Windows code signing (tracked separately).
- Beta or nightly channels, downgrades, and a full settings screen.
- Release notes rendered inside the app.

## Success Criteria *(mandatory)*

- **SC-001**: Before merge, a real old-to-new update against a test endpoint
  succeeds for every format in FR-009, with unsaved drafts intact.
- **SC-002**: An update with an invalid signature is rejected in testing.
- **SC-003**: With automatic checks off, MarkPad makes no update request until the
  user clicks Check now.
- **SC-004**: Frontend tests, lint, and build, and the Rust fmt, clippy, check,
  and tests all pass.
- **SC-005**: The first release with the updater publishes a `latest.json` that
  covers every format.

## Delivery

One issue and one pull request, in small commits. The maintainer adds the signing
key and its password as GitHub Actions secrets before the release is cut.
