# S113 Synthetic matter timeline review

Call reviewTimeline(input) in scripts/review.cjs with a fixed synthetic event history and jurisdiction checklist.

Check explicit sequence, chronological order and allowed transitions. Stop inferring state after the first unresolved event.

Status: candidate contract draft, pending domain review.

Version 0.1.0 implements this synthetic subset of the [original specification](../../work-stack-v1/skills/S113-matter-management.md).

Return a review-only draft. Do not create, reopen, close, route or schedule any matter.
