# S058 Attribution

Status: candidate contract draft, pending domain review. W023 and W025 consume S058. The [original S058 contract](../../work-stack-v1/skills/S058-attribution.md) remains the source.

## Candidate 0.1.0

The candidate applies a declared last-touch or last-non-direct-touch accounting rule to synthetic conversions and touchpoints. Time boundaries are explicit UTC, and each conversion has at most one channel credit. If chronology, the latest channel, or the completeness of touch history is unknown, the conversion remains held. A ledger balances credited, unattributed and held outcomes against the conversion total.

The result is mechanical accounting for review. It does not collect or link real user data, call analytics providers, estimate causal effects, optimize campaigns or change any external state.
