# S056 Paid Ads

Status: candidate contract draft, pending domain review. W023 consumes S056. The [original S056 contract](../../work-stack-v1/skills/S056-paid-ads.md) remains the source.

## Candidate 0.1.0

The candidate reconciles a bounded synthetic campaign budget envelope by channel and relative planned days. It multiplies each declared daily allocation by its days, adds the separate reserve and compares the sum to a same-currency cap. Unknown amounts stay unknown. Known allocations above the cap remain visible even when other inputs are missing. A lower bound below the cap cannot establish budget headroom while inputs are incomplete.

This draft reports arithmetic for human review. It cannot change a live budget, place ads, choose an audience, evaluate actual ad performance or access any provider.
