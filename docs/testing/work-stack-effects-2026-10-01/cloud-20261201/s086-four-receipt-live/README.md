# S086 0.4.0 live four-receipt cases

Run from the repository root:

```sh
./node_modules/.bin/tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261201/s086-four-receipt-live/isolated.sh
./apps/api/node_modules/.bin/tsx apps/api/scripts/check-s086-exact-assessment-packet.ts --version=0.4.0
```

The first command exited 0 with one integration test passing. Both case scenarios went through isolated HTTP, Postgres-backed trials, the real queued worker and local sandbox, object storage and member readback. The second scenario used a source row with a missing amount. The result had an explicit missing-amount sample, no numeric bridge, and retained the finance hold. Existing denial, revocation and stale-source assertions also passed. Containers were cleaned by the isolation harness.

The published candidate source digest is in `gates.json`. The evaluation suite digest was `sha256:323dc7c760f3ac34dd0c5e5e7dd57570885c1c1d3e45673086d236bfed59e23e`. Fixture digest was `sha256:7ab21632f9191509463e5297398109f88755e0db6d94a5febe33f9e6a30025f1`. Grader was `s086-four-receipt-draft-0.4.0`.

The test compares the runtime finance outcomes to the authored suite's cases and grades receipt and draft preservation against the newly persisted upstream records. The live cases have server-issued receipt IDs and the second includes a real missing-amount sample. They differ from the archived static case inputs, so their evidence stays in this attachment. The exact preflight exited 1. G4 returned `REPORT_STALE` with no matching trusted loopback report. G3 coverage is incomplete and G5 returned `PRIOR_GATE_FAILED`.
