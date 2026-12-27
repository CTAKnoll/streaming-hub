# WP03a verification

`npm run typecheck`, `npm run build`, and `node --test compiled/tests/integration/viewers.test.js` pass. The shared CORE-01 contract runs against a temporary disk database, including concurrent Promise resolution, deduplication and order independence. Additional checks cover schema constraints, validation and rename, explicit confirmation, reopening with unconfirmed preselection, archival invalidation, and preservation of historical membership.

Resolution uses an immediate transaction and checks that stored relational membership matches the canonical JSON key and count. Concurrent calls in the shared contract run in one synchronous SQLite owner; multi-process upgrade or writer coordination is outside this package. Confirmation is process-instance state and must be requested again after constructing a new repository. Launch admission and service settings are outside this package.
