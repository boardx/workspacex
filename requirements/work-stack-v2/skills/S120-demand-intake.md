# S120 Demand Intake

Status: candidate contract draft, pending domain review. The [original S120 contract](../../work-stack-v1/skills/S120-demand-intake.md) remains the source.

## Candidate 0.1.0

The candidate checks a synthetic administrative demand packet against a provided intake policy. It matches scope, declared region, request type and document slots. It exposes missing, conflicting or pending evidence. It preserves a cited reply date only when supplied by the fixture. It never calculates a legal deadline.

The result is a packet for human review. It does not assess merits, interpret legal obligations, select a recipient, open a matter, schedule reminders, or produce or send a response.
