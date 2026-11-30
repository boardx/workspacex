---
name: portfolio-monitoring
version: 0.1.0
capability_id: WX-WORK-S099
metadata:
  work:
    stableId: S099
    evalSuiteId: S099
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S099-portfolio-monitoring.md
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
        scope:
          type: string
          const: offline-portfolio-concentration
        snapshot:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        groups:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              valueMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
              comparisonCeilingBps:
                type: integer
                minimum: 0
                maximum: 10000
            required:
              - id
              - valueMinor
              - comparisonCeilingBps
            additionalProperties: false
          minItems: 1
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - snapshot
        - groups
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        snapshot:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        totalMinor:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 32000000000
            - type: "null"
        groups:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              weightBps:
                anyOf:
                  - type: number
                    minimum: 0
                    maximum: 10000
                  - type: "null"
              status:
                type: string
                enum:
                  - within-input-ceiling
                  - above-input-ceiling
                  - zero-total
                  - incomplete-snapshot
            required:
              - id
              - weightBps
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - snapshot
        - totalMinor
        - groups
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S099 offline portfolio concentration comparison

Call check(input) in scripts/check.cjs to compare synthetic group shares with supplied ceilings.

Preserve incomplete and zero denominators for human review.
