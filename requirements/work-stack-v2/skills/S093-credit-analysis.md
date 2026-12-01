# S093 Credit Analysis

Status: candidate contract draft, pending domain review.

D022, D033 and D051 list S093 in their composition. The professional scope comes from [the original S093 specification](../../work-stack-v1/skills/S093-credit-analysis.md). The 0.1.0 candidate implements a narrower synthetic debt-service coverage calculation for one month and currency.

The candidate takes cash available, principal due and interest due in exact minor units, with a source reference for each provided figure. It checks the month and currency against the declared basis. It computes debt service from principal plus interest and uses that denominator for the cash coverage ratio when positive. Missing components, mismatched basis and zero debt service cannot produce a coverage ratio. Output preserves the calculation inputs and flags unresolved evidence for review.

This candidate supports synthetic evaluation only. It does not assign a credit rating, approve lending, issue investment advice, or perform external writes. Qualification and role binding require their own evidence.
