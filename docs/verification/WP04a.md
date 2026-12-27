# WP04a verification

The scripted supervisor implements the frozen playback port. It records simulated spawn, placement and close requests, rechecks the issued reference and identity before acting, and observes closure separately from a close request. Script events model window arrival, replacement, manual close and display loss. Tests cover independent proof, pre-existing and ambiguous windows, timeout, cancellation and late arrival, PID reuse, display loss and manual closure.

`npm run typecheck`, `npm run build`, and `node --test compiled/tests/unit/supervisor.test.js` passed (5 tests).

Public imports: `ScriptedWindowSupervisor` and `ScriptEvent` from `tests/support/supervisor`; `WindowIdentityEvidence`, `sameWindow`, `provesNewWindow`, and `stillOwned` from `src/infrastructure/playback/ownership`.

The evidence string is a placeholder for evidence validated by a trusted independent launch ownership mechanism. This helper does not validate or obtain such evidence, provide an OS probe, validate atomicity of an OS operation, or establish that Windows can provide the evidence. A caller must only supply independently verified evidence and must recheck at the actual point of operation. The fixture uses timers and does not implement the launch coordinator, real displays, process spawning, or operating-system effects. Hardware behavior and actual ownership proof remain unverified.
