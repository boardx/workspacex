# S086 — Audit Support

Status: candidate implementation; independent professional review and G0–G5 qualification incomplete.
Stable identity and intended professional scope remain the original [v1 S086 contract](../../work-stack-v1/skills/S086-audit-support.md). This document identifies the exact current implementation; it does not reduce that contract's acceptance requirements.

## Current exact candidate

- Source coordinate: work-audit@0.1.0 / audit-support@0.1.0, immutable `skills/starter-packs/work-audit/0.1.0.json`.
- Canonical executable input/output contract: `packages/contracts/src/audit-support-candidate.ts`. Generated inline metadata must pass `gen-audit-support-schema.ts --check`.
- Actual method: `skills/work-audit/audit-support/scripts/check.cjs` checks bounded caller-supplied synthetic control fields. Missing or null remains missing; explicit zero/false is present. Mismatched declared project evidence emits a scope denial without that source reference.
- Output: sample-specific field checks, evidence references, unknowns, proposed human review, validation scope and risk flags. `professionalOpinion=not-provided`, `humanDecisionRequired=true`, no external effects.
- This is a supplied-material field-presence slice, not financial-statement auditing, control effectiveness, verified source retrieval, professional eligibility, regulatory coverage or an audit opinion. It cannot alone qualify S086 or any role using the broader original contract.

## Existing runtime and permission boundary

Use the normal starter-pack import and immutable Skill version reader; the version's hashes must be checked before execution. The existing HTTP asynchronous Skill trial-run path loads the complete package, executes it through the existing sandbox port, persists trial status and output bytes, and permits only the submitting actor to read the trial. It is a preview runtime, not a native Agent session or formal role installation.

A controlled generator plus actual L2 process execution provides repeatable mechanical evidence only. L1 network isolation, model interpretation, finance-method quality and production provider access require their own evidence. Pack dependencies grant no authority to retrieve another project's evidence. Trial output is not automatically a project artifact.

## Qualification still required

Preserve the original v1 evaluation and acceptance bar: happy path, missing-is-not-zero, denied tools, injection, locale mismatch, conflicting/stale evidence, no-Skill baseline comparison, and professional review of the full method. G3 permission/injection suite, G4 actual registered subject execution and G5 a valid comparable baseline are not replaced by this document or component tests. No approval checkbox, Verified promotion or official Agent pin is authorized by this authoring step.

The current normal gate runner and importer must persist their actual per-version decisions, including failure and missing-suite results. The current-version promotion route must continue to return WORK_EVAL_G5_NOT_PASSED until its unmodified gate requirements are met. Do not borrow S003 evidence, use a straw baseline or call a narrow synthetic success complete S086 qualification.
