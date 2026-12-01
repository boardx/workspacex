# S114 Synthetic matter intake

Call prepareIntake(input) in scripts/intake.cjs with the declared lane, explicit requested date, fixed observation date and synthetic source references.

Use only the selected jurisdiction checklist for required evidence slots. Distinguish unknown lane, date and source gaps.

Status: candidate contract draft, pending domain review.

Version 0.1.0 implements this synthetic subset of the [original specification](../../work-stack-v1/skills/S114-matter-intake.md).

Compare requested dates for triage only. Keep the output pending human review and do not create, route, schedule, publish, or send a matter.
