# S163 Dashboard Design

Status: candidate contract draft, pending domain review.

W058 and W059 reference S163. This synthetic project-scoped candidate prepares a bounded trend and snapshot widget plan. It records each exact metric definition reference, unit, grain, freshness requirement, and required project read access. A missing metric or freshness policy is explicit. Display grain and units must match their declared definitions, and two competing versions of one metric require resolution. Duplicate widget IDs fail.

The references describe fixture evidence in this version. Actual source resolution and compatible S166 evidence are separate integration steps. The required project access field states a requirement rather than an authorization. This candidate performs no scheduling, access changes or dashboard writes.

The planner reuses the S166 metric coordinate `metricId` and semantic `version`. The separate `versionId` and digest identify the supplied source artifact. A future authorized adapter must retain that distinction, map `utc-day` or `iso-week-utc` to the matching display grain, and treat a missing S166 output unit as an unresolved metric.
