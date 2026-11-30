# S090 — Model Audit

Status: candidate contract draft, pending domain review.

The original catalog contract assigns S090 the model-audit method, including a traceable view of formulas, assumptions, and validation results. W038 consumes it. S090 checks model logic and should preserve the distinction between a recomputed discrepancy and an unknown result.

## Candidate 0.1.0

The trial accepts bounded synthetic integer input cells and one-level sum checks with declared constituent cell IDs, reported values, and source references. It recomputes each sum and records whether it matches. Missing input cells, unknown input values, and unknown reported values remain unknown. Duplicate cell identities and references to another output check fail the trial. Output preserves the formula and input evidence references and requires human review.

The slice has no workbook parser, nested formula evaluation, change application, financial recommendation, or audit sign-off. Broader formula coverage and source binding require domain review. Acceptance requires versioned independent data, reviewers, and evidence under the current qualification gates.
