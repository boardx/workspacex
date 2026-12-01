# S086 0.4.0 exact live evaluation

From the repository root run the existing no-build isolation harness:

```sh
./node_modules/.bin/tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261201/s086-four-receipt-live/isolated.sh
```

Integration exited 0 with 1/1 passing. Component regressions for the exact pin, finance developer cases and assessment packet exited 0 with 8/8 passing. The temporary evaluation root produced a standard loopback report with 2/2 passing using two fresh HTTP trials. The host checked each persisted version digest against Postgres and compared the saved artifact to its member HTTP readback. The queue used the actual local sandbox with zero model calls. The existing permission and stale-source checks still passed.

The evidence attachment records the precise suite, fixture, grader and Skill digests, evaluation report, runtime receipt IDs and temporary gate evaluation. G0–G2 and G4 passed in that temporary gate evaluation. G3 remains missing required suite coverage. G5 returned `PRIOR_GATE_FAILED`; the suite does not declare a baseline. The report and gates were archived here, with no qualification writeback or promotion.
