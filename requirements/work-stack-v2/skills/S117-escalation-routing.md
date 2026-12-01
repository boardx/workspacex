# S117 Synthetic escalation routing proposal

Call proposeRoute(input) in scripts/route.cjs with an explicit synthetic classification and a fixed jurisdiction routing table.

Propose only one exact enabled match. Missing classifications, disabled rules and multiple matches remain unresolved.

Status: candidate contract draft, pending domain review.

Version 0.1.0 implements this synthetic subset of the [original specification](../../work-stack-v1/skills/S117-escalation-routing.md).

Produce a review-only suggestion. Do not notify a queue, assign an owner, or execute an escalation.
