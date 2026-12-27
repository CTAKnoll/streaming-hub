# M2 failed checks preserved

- Host `node` was initially not in `PATH`. Used the existing Node 24.24.0 binary in `/tmp/opencode/streaming-hub-linux.mMRYcSvS/node-v24.24.0-linux-x64/bin`; a fresh machine should set up its own supported Node.
- First WP07 commit failed because Git had no author identity. Repeated with per-command local identity; no global Git configuration changed.
- In wave 2, both workers' isolated compile and targeted suites passed, but their checkout-wide compile failed on `tests/unit/outbox.test.ts:60`, `TS2352`. The shared `Capture` contract was fixed distributively, and Sol removed the invalid test cast. Rechecked the integrated suites.
- First OBS integration run failed in four cases with SQLite `6 values for 7 columns` in the fixture E6/E7 work seed. Corrected the seed (not the tested scenario or expected output) and reran all four.
- First OPS-01 restore run failed closed with `Close all database owners before restore`: an online backup retained WAL-mode header/sidecar behavior. Finalization now verifies standalone rollback-journal snapshots, and offline validation distinguishes the live file from the portable snapshot. Reran corrupt and valid restore with policy and pointer assertions.
- Full npm development audit remained nonzero; production-only audit passed. No force-upgrade applied to M1 test or distribution tooling.
- Windows/Edge app mode, commercial provider traces, local Plex access, projection/controller, and packaged Windows checks were not run. These are outstanding device/authorization prerequisites, not passing fixture substitutes.
