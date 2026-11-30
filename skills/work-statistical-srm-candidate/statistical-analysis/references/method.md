# S161 allocation preflight scope

The reviewed S161 contract requires a sample-ratio mismatch check before analyzing experiment outcomes. This executable candidate screens two-arm synthetic allocation counts. It uses Pearson's chi-square statistic with one degree of freedom. The fixed critical value corresponds to an upper-tail probability of 0.001. The reported p-value is numerically integrated. Both expected counts must be at least five, and the randomization and counting units must agree.

The fixture declares two separate, project-scoped evidence references. Their versions, digests and anchors are preserved in the report alongside hashes of the exact serialized input and executed script. The candidate cannot verify fixture provenance, source authority, independent assignments, completeness or S158 validation. It never reads or reports outcome measurements. A passing screen permits human review of the allocation evidence and does not qualify the experiment design or any result.
