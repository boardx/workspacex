# S152 Procurement Planning

Status: candidate contract draft, pending domain review. W054 consumes S152. The [original S152 contract](../../work-stack-v1/skills/S152-procurement-planning.md) remains the source.

## Candidate 0.1.0

From a bounded synthetic planning fixture, allocate committed supply in earliest-due order to net requirements already adjusted for inventory. A supply line can be used only once, for the same SKU and unit, and only at or after availability. Proposed commitments do not count. An unknown earlier requirement makes subsequent requirements for that SKU unresolved; incomplete commitment coverage never becomes a definite shortfall. Where policy states a review lead time, the result includes a relative review day for known uncovered needs.

The result is a draft for review. It does not select vendors, create orders, reserve supply, or contact external providers.
