# WP05a verification

`ManagedLaunchCoordinator` implements the frozen playback port. Admission is acquired before the first await. It records lifecycle transitions, uses bounded waits and cancellation, restores on failures and display loss, makes at most one close request, and does not use an unverified candidate for window operations. It observes actual closure and recovers the journal on construction. Window ownership and physical OS operations remain the supervisor's responsibility.

WIN-01 unit fixtures cover concurrent starts, duplicate and stale returns, timeouts, cancellation and late arrival, manual closure, display loss, and recovery after a crash. `npm run typecheck`, `npm run build`, and targeted `node --test compiled/tests/unit/launch-coordinator.test.js` passed (5 tests).

A timeout cannot cancel a supervisor implementation that ignores its signal or reverse effects already started inside it. In particular, the supervisor must recheck ownership immediately before any OS effect. The coordinator does not implement Windows integration, and no media end is inferred from window closure.
