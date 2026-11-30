---
name: workforce-economics
version: 0.1.0
capability_id: WX-WORK-S138
metadata:
  work:
    stableId: S138
    evalSuiteId: S138
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S138-workforce-economics.md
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
          const: offline-workforce-cost-scenarios
        costLimitMinor:
          type: integer
          minimum: 0
          maximum: 1000000000000
        scenarios:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              regularHours:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              regularRateMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              extraHours:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              extraRateMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              fixedCostMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
            required:
              - id
              - regularHours
              - regularRateMinor
              - extraHours
              - extraRateMinor
              - fixedCostMinor
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - costLimitMinor
        - scenarios
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scenarios:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              laborMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 2000000000000
                  - type: "null"
              totalMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 2000001000000
                  - type: "null"
              deltaToLimitMinor:
                anyOf:
                  - type: integer
                    minimum: -1000000000000
                    maximum: 2000001000000
                  - type: "null"
              state:
                type: string
                enum:
                  - within-limit
                  - above-limit
                  - incomplete
            required:
              - id
              - laborMinor
              - totalMinor
              - deltaToLimitMinor
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - scenarios
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S138 offline aggregate workforce cost comparison

Call compare(input) in scripts/compare.cjs to sum synthetic scenario costs in one currency.

Report variance against the supplied cost cap and keep missing inputs distinct.
