# S150 Inbox Triage

Status: candidate contract draft, pending domain review. The [original S150 contract](../../work-stack-v1/skills/S150-inbox-triage.md) remains the source.

## Candidate 0.1.0

The candidate classifies one synthetic metadata record per thread into a human review queue. It checks known deadlines against a bounded review horizon, describes unknown deadlines, owners or dependencies explicitly, and exposes conflicting reference-only declarations. The record retains the exact fixture source reference. It does not infer obligations from message bodies or infer whether any person is authorized.

The result is a review draft. It does not read a mailbox, send or forward messages, archive items, assign ownership, contact providers or schedule actions.
