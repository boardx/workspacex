---
name: workforce-planning
version: 0.1.0
capability_id: WX-WORK-S137
metadata:
  work:
    stableId: S137
    evalSuiteId: S137
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S137-workforce-planning.md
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
          const: offline-aggregate-capacity
        groups:
          type: array
          items:
            type: object
            properties:
              unit:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              period:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              demandMinutes:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              staffedMinutes:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              committedMinutes:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
            required:
              - unit
              - period
              - demandMinutes
              - staffedMinutes
              - committedMinutes
            additionalProperties: false
          minItems: 1
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - groups
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        groups:
          type: array
          items:
            type: object
            properties:
              unit:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              period:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              netMinutes:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              balanceMinutes:
                anyOf:
                  - type: integer
                    minimum: -1000000
                    maximum: 1000000
                  - type: "null"
              status:
                type: string
                enum:
                  - headroom
                  - shortfall
                  - balanced
                  - unknown
                  - inconsistent
            required:
              - unit
              - period
              - netMinutes
              - balanceMinutes
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - groups
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S137 offline unit capacity comparison

Call compare(input) in scripts/compare.cjs to compare synthetic unit-period capacity and demand.

Return headroom, shortfall or unknown against the stated inputs for human review.
