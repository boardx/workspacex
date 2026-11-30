# S083 — Reconciliation

Status: candidate contract draft, pending domain review.

The original catalog contract assigns S083 the reconciliation method. W033, W036, and W038 consume it. W038 also uses S158 for independent data validation. The project defines authorization, retention, and approval separately from the Skill.

## Candidate 0.1.0

The trial accepts two bounded synthetic snapshots, one currency, integer minor units, stable exact keys, and a source reference per row. Duplicate keys on either side fail the entire trial. The candidate checks one ledger row against one statement row for every key in their union. A numeric delta is ledger less statement. Missing sides and unknown amounts have separate states and no numeric delta. Output keeps both source references and requires human review.

The slice does not claim coverage for fuzzy or grouped matching, conversions, unmatched timing adjustments, permissioned live sources, or posting. A production candidate needs an authorized fixed source contract, approved handling of timing and currency, and independently reviewed acceptance evidence. A fixture reference does not establish source access.
