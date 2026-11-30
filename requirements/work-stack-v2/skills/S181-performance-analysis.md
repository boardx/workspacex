# S181 Performance Analysis

Status: candidate contract draft, pending domain review.

This synthetic slice documents the baseline and candidate latency for one stated operation in integer milliseconds. It retains both evidence and workload references. Complete series with at least 20 observations report nearest-rank p50 and p95. Missing observations suppress percentile output. A claimed workload mismatch suppresses the baseline-to-candidate difference. The optional p95 budget comparison refers only to the candidate observations. Duplicate sample identities and reused baseline and candidate evidence references are rejected.

The 20-sample floor is a development convention rather than statistical qualification. This draft does not collect telemetry, benchmark production, explain a cause, or change a service. Its result requires human review.

Version 0.2.0 binds separate current synthetic baseline, candidate and budget uploads by exact version and digest. The budget must cover the same operation and workload as the candidate. An independently authorized baseline can describe a different workload, in which case the draft continues to suppress comparative p95. Stored bytes and all three sources are checked before deterministic preparation. Product trial admission and the final pre-save source recheck remain separate implementation steps.
