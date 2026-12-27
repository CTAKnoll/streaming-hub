# M2 local data and observation lab

**Checkpoint only.** The desktop app does not start an observation listener, pair a real browser, capture provider pages, or claim tabs. Production provider launches behave as they did in M1. Data controls are available in Settings; recording preferences alone do not enable capture. The lab is separate from the packaged app and must use a fresh disposable browser profile.

## Harmless Windows Edge lab (not commercial telemetry)

1. In a clean checkout with pinned dependencies, run `npm run build` and `npm run build:extension-lab`. Use the supported Edge version on Windows with a disposable, signed-out test profile. From `edge://extensions` in that profile, enable developer mode there only and load unpacked `dist/extension-lab`. Record the Edge version and extension ID, not browser identity or configuration.
2. In a local interactive terminal (no console capture or terminal logging), run `npm run observation:lab -- EDGE_EXTENSION_ID`. It creates a temporary **synthetic-only** SQLite database and a disposable source. The loopback socket listens on `127.0.0.1:45435`. If in use, stop and diagnose rather than changing listener scope. Enter the displayed **lab** source ID and secret into the extension popup; never enter subscription credentials. The lab secret is only for that run. Do not save or share it.
3. Use **Queue synthetic trace** and check four facts and no attribution. Disconnect or suspend only the disposable worker; test offline queue and retry without reporting sequence samples as playback. Close the lab with Ctrl+C, remove the unpacked extension, and discard the disposable profile. The lab runner deletes its temporary DB on normal shutdown; hard-crash persistence is covered by the separate OBS-01 test, not this disposable runner.
4. Next, test a real extension-controlled bootstrap and same-tab navigation on harmless media in Edge app mode. Prove an independently opened tab in the same profile cannot inherit a launch, including navigation, reload and reconnect. Extend capture and launch composition only after those checks. The published lab does **not** implement this bootstrap. The M1 OS window-ownership check is independent and still required for placement or close.
5. With the user present and separately authorized, validate one commercial provider using its normal browser and supported DRM path. Verify stable media ID, clocked position/state/seek/runtime subset, restart/replay and unknown vs. managed attribution. Record only sanitized capability and synthetic reproductions, not actual history, media, auth, or URLs containing private identifiers. No provider-specific adapter is currently enabled. Plex structured fixtures are not a substitute for commercial evidence.

The bridge admits one configured extension origin and requires a high-entropy per-source credential on every connection. Verifiers in the lab are in-memory; pairing/revocation for real deployments, extension-hosted per-tab claim handling, and any supported provider commands still need deployment work. The endpoint has no generic IPC, arbitrary navigation, or seek command. This boundary protects against unrelated sites and unauthorized clients, not software already running as the same local OS user. It is not a design for remote access.

Recording defaults off and requires both a global and per-service opt-in. Revision changes invalidate unsent old-period events; the lab outbox purges them, counts loss and retains gaps. An authenticated, authorized identical retry of a fact already committed can be acknowledged even after collection is disabled. A disconnected worker cannot learn of a change immediately; current policy is rechecked in SQLite before inserting. Normal restore rotates the current permissions and revokes restored sources and their bindings, so old queued data cannot re-enable capture.

## Manual history

Select **Import history for …** in Settings and choose a file you are authorized to use. Preview shows the number of validated rows before committing. Default attribution is unknown; assigning to confirmed viewers is a separate explicit checkbox. The UI does not scrape or automatically identify provider profiles. Its manual files do not supply a verified media scope, so do not expect automatic canonical matching or pointer seeding from this UI.

- JSON format: `{"version":1,"records":[{"recordKey":"example-1","mediaKey":"example-movie","kind":"movie","viewedAtMs":1800000000000,"completed":true,"positionMs":null,"runtimeMs":null}]}`
- CSV format: exact column header `recordKey,mediaKey,kind,viewedAtMs,completed,positionMs,runtimeMs`; use empty fields for nullable values. The byte limit is 2 MiB, rows are limited to 5,000, keys must be opaque identifiers, and duplicate row keys within a file are rejected. Use stable record keys on re-import. Revised facts are retained separately. Keep file and export private.
- The Home correction panel appears only for the actual immediately preceding terminal launch with recorded observations. Reassignment updates the current and remembered viewer selection; exclusion and undo leave that selection unchanged. Original observations persist. For unusual ranges or ambiguous evidence, do not assume old pointers can be rebuilt exactly.

## Backup, restore, export

The app schedules an online SQLite backup two seconds after startup and checks hourly while open. It keeps one verified snapshot per UTC day and retries on later hourly ticks after a failure. Smoke mode does not run the scheduler. Verified snapshots go in the app-data `backups/` folder, retaining seven daily files. Migration from schema 1 preserves a separate verified pre-upgrade copy. Backups contain **private viewing data and local settings**, not a portable export. Do not put backups in a shared or cloud-synced location. Restrict archive access using OS permissions.

To test backups independently, build and use **disposable** directories and files first. Close the app, all other hub instances and DB tools before using either administrative command:

```sh
node build/history-ops.cjs backup /absolute/path/hub.sqlite /absolute/path/dedicated-backup-dir
node build/history-ops.cjs restore /absolute/path/hub.sqlite /absolute/path/snapshot.sqlite --replace-offline
```

Restore verifies the original and candidate, retains a verified original file beside the DB, preserves current recording choices with fresh revisions, invalidates pairing/bindings and clears disposable catalog cache. Stop if a WAL/SHM/journal file suggests another owner or a pending recovery; do not delete sidecars to force a restore. A removed or stale pairing must be separately re-authorized; this milestone does not ship live pairing.

**Export private history** opens the native save dialog and never overwrites an existing file. JSON includes the export-format version, millisecond units and allowlisted viewing, import, provenance, rating and pointer fields. A validated manual import revision includes its original record key, media key, and kind even without a canonical match; arbitrary source payloads are not exported. Browser directories, provider credentials, bridge credentials and raw pairing data are omitted. It still contains household history and is not safe to share as a diagnostic. Export is not a database backup or re-import format.
