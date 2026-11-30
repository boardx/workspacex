# S166 Metric Definition

Status: candidate contract draft, pending domain review.

W058 and W059 consume S166. The source contract is the original [S166 Metric Definition](../../work-stack-v1/skills/S166-metric-definition.md).

## Candidate 0.1.0

This executable candidate accepts bounded synthetic project scope, a proposed metric ID and version, one source schema reference with version, digest and anchor, a known field inventory, a UTC calendar window, and an optional declared owner. The output is a reviewable draft definition for a distinct count, sum or same-unit ratio. Missing fields, unit or ownership remain explicit gaps. Duplicate field keys, incompatible fields or units, and a ratio using the same field twice are rejected. Missing values and zero denominators must be represented as unknown when a future consumer evaluates the definition.

The draft checks the declared schema and records the declared evidence without verifying project authority or fetching the source. It does not compute observations, persist a canonical metric, authorize thresholds, activate a monitor or publish to a dashboard. W058 and W059 retain execution, authorization, and human review. The published path requires server-confirmed provenance, qualified versions and independent evidence.

Version 0.2.0 adds deterministic preparation from one authorized current field catalog in the requested project. The server verifies source version and bytes, and derives the scope, field declarations and evidence anchor from the catalog. The immutable method produces the same pending-review draft contract. Confirming the source coordinate leaves metric authority and owner review pending. Product admission and revalidation before saving are separate integration steps.
