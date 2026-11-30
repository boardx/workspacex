---
name: performance-analysis
version: 0.1.0
capability_id: WX-WORK-S181
metadata:
  work:
    stableId: S181
    evalSuiteId: S181
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S181-performance-analysis.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        operation:
          type: string
          pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
        budgetP95Ms:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 3600000
            - type: "null"
        baseline:
          type: object
          properties:
            evidenceRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            workloadRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            samples:
              type: array
              items:
                type: object
                properties:
                  sampleId:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  latencyMs:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 3600000
                      - type: "null"
                required:
                  - sampleId
                  - latencyMs
                additionalProperties: false
              minItems: 1
              maxItems: 200
          required:
            - evidenceRef
            - workloadRef
            - samples
          additionalProperties: false
        candidate:
          type: object
          properties:
            evidenceRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            workloadRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            samples:
              type: array
              items:
                type: object
                properties:
                  sampleId:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  latencyMs:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 3600000
                      - type: "null"
                required:
                  - sampleId
                  - latencyMs
                additionalProperties: false
              minItems: 1
              maxItems: 200
          required:
            - evidenceRef
            - workloadRef
            - samples
          additionalProperties: false
      required:
        - syntheticOnly
        - operation
        - budgetP95Ms
        - baseline
        - candidate
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-latency-comparison-draft
        operation:
          type: string
          pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
        method:
          type: string
          const: nearest-rank
        baseline:
          type: object
          properties:
            evidenceRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            workloadRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            known:
              type: integer
              minimum: 0
              maximum: 200
            missing:
              type: integer
              minimum: 0
              maximum: 200
            p50Ms:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 3600000
                - type: "null"
            p95Ms:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 3600000
                - type: "null"
          required:
            - evidenceRef
            - workloadRef
            - known
            - missing
            - p50Ms
            - p95Ms
          additionalProperties: false
        candidate:
          type: object
          properties:
            evidenceRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            workloadRef:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            known:
              type: integer
              minimum: 0
              maximum: 200
            missing:
              type: integer
              minimum: 0
              maximum: 200
            p50Ms:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 3600000
                - type: "null"
            p95Ms:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 3600000
                - type: "null"
          required:
            - evidenceRef
            - workloadRef
            - known
            - missing
            - p50Ms
            - p95Ms
          additionalProperties: false
        p95DeltaMs:
          anyOf:
            - type: integer
              minimum: -3600000
              maximum: 3600000
            - type: "null"
        budgetP95Ms:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 3600000
            - type: "null"
        budgetStatus:
          type: string
          enum:
            - within-budget
            - over-budget
            - unverifiable
        blockers:
          type: array
          items:
            type: string
            enum:
              - workload-mismatch
              - incomplete-samples
              - fewer-than-20-samples
              - missing-budget
          maxItems: 4
        requiresHumanReview:
          type: boolean
          const: true
      required:
        - scope
        - operation
        - method
        - baseline
        - candidate
        - p95DeltaMs
        - budgetP95Ms
        - budgetStatus
        - blockers
        - requiresHumanReview
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S181 synthetic latency comparison

Call compare(input) in scripts/compare.cjs with bounded synthetic millisecond timing samples.

Retain sample evidence, use nearest rank, and separate incomplete measurements from an observed budget breach.
