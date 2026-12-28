# M2 repair verification and actual-app Playwright audit

**28 December 2026 — both reported defects fixed; local UI workflows pass; M2 acceptance remains open.**

Verified the preserved working tree at `9360da8`, including the existing uncommitted browser changes. Production code was not modified by this verification. This run does not independently certify a clean archive or packaged build.

## Repair verification

- `e7efe80`: whole-launch pointer restoration now recognizes a causally retracted seed without overriding intervening manual/independent intent.
- `aefa2e3`: export projects validated manual record/media keys and kind per revision, including unmapped media.
- Both original independent failing probes now pass. All **10/10 audit probes** pass.
- Build and production/migration checks pass; **42/42 unit tests** and **35/35 integration tests** pass.
- New normal-suite regressions cover both correction orderings, reversals, manual intent, revision-level export identity, real history IPC, lost-ACK delivery/restart, import boundaries and backup/restore cases.
- Operations wording now accurately describes hourly backup retry and the export-format version.

## Actual Electron application

Used Playwright's Electron launcher against the actual `main.js`, compiled renderer, isolated preload, IPC handlers and SQLite. The launcher wrapper only sets a fresh disposable `userData` path. The normal app runs with `--dev`, not smoke mode; write handlers and the backup scheduler are active.

Seeded four synthetic playback observations through the observation application before launch, plus synthetic known titles and viewers. Repository fixture shorthand viewer/set IDs were adapted to valid UUIDs before insertion. These fixtures establish a preceding observed launch without pretending to collect browser playback.

Actions were Playwright clicks, checkbox changes, dropdown selections and Escape. SQLite assertions independently checked persisted consequences. Electron native open/save dialog methods returned test paths or cancellation; the native OS picker itself was not driven. Import parsing, commit, export writing and all remaining application logic were real.

### Passed workflows

1. Attribution cancel writes no correction.
2. Reassign Alice's preceding launch to Bob: selection and 15,000 ms pointer update.
3. Exclude, then undo: Bob's pointer returns; raw observations remain byte-for-byte equivalent.
4. Recording defaults off; global/Netflix settings save independently of Hulu.
5. Manual JSON import preview defaults to unknown; cancel writes nothing.
6. Commit unknown import, then repeat: one new record, then one unchanged record.
7. Explicit import assignment uses confirmed Bob selection.
8. Export through Settings retains the unmapped manual media identity.
9. Existing export filename fails without overwriting its bytes.
10. File-picker cancellation leaves import data unchanged.
11. Malformed manual import fails without writes.
12. Category review validates required fields and persists Bob's individual “liked” rating.
13. Full app restart preserves selected Bob, pointers, imports, ratings and distinct recording preferences; selection correctly requires reconfirmation.

No application failure was found in these workflows. Harness setup needed three corrections: fixture end time must follow its synthetic start time; shorthand fixture IDs are invalid at the production viewer API; select locators needed prefix matching for the actual accessible names. Failed attempts are retained under `/tmp/opencode/m2-playwright-{12d2NC,YzbK5A,mXJVRj}`; these are not production regressions.

## Evidence and reproduction

- [Machine-readable successful results](playwright-evidence/results.json)
- [Home screenshot](playwright-evidence/home.png)
- [Settings screenshot](playwright-evidence/settings.png)
- Successful complete traces: `/tmp/opencode/m2-playwright-sxSH9u/evidence/first-run.zip` and `restart.zip`.
- Disposable SQLite, input and export: `/tmp/opencode/m2-playwright-sxSH9u/`.
- [Reproducible Playwright script](playwright-audit.cjs). Each run creates a new disposable directory and retains evidence.

```sh
export PATH=/tmp/opencode/streaming-hub-linux.mMRYcSvS/node-v24.24.0-linux-x64/bin:$PATH
npm run build
npm run test:contract
node --test docs/verification/m2/audit-probes.cjs
PLAYWRIGHT_MODULE=/tmp/opencode/streaming-hub-chrome-check.1Bk48DkH/node_modules/playwright-core \
  node docs/verification/m2/playwright-audit.cjs
```

An existing external Playwright installation was used; no dependency or lockfile changes were needed. Elsewhere, set `PLAYWRIGHT_MODULE` to an installed `playwright-core`.

## Remaining acceptance limits

The UI explicitly reports **“Live collection unavailable in this build.”** Recording preferences persist but do not activate a desktop observation bridge. Thus actual commercial playback → observed history → return/correction is still unverified and not enabled end to end.

Windows/Edge, installed extension worker lifecycle, projector/controller, commercial providers and Plex were not exercised. Known-title review used seeded catalog titles; automatic review offers/progress evaluation remain unfinished. Granular correction reconstruction and production personal/series rollups retain the previously disclosed limitations. Native picker interaction, CSV via UI and packaged Windows operation are outside this run.

The original audit is historical evidence: its two defects are closed by this verification, while its broader completion claim must still be qualified.
