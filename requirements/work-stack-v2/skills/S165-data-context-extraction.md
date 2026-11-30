# S165 Data Context Extraction

Status: candidate contract draft, pending domain review. W059 consumes S165. The original [S165 contract](../../work-stack-v1/skills/S165-data-context-extraction.md) remains the source.

## Candidate 0.1.0

The method extracts row grain, time basis and requested field declarations from bounded synthetic dataset metadata. Each fact retains the exact source ID, version, digest and anchor. Missing declarations remain unknown. Conflicting alternatives are preserved with their individual evidence. Agreement records all contributing references and remains a declaration for review.

The source set must use one project and dataset. Multiple revisions of the same source, duplicate field declarations and duplicate requested fields are rejected. Null units and nullability remain explicit. A missing numeric unit or nullability marks the draft as needing evidence unless a conflict already requires review. The candidate does not query data rows, verify source permission or freshness, activate monitoring, or promote declarations to authoritative facts. Before normal product use, the caller must resolve readable exact sources and use qualified versions.
