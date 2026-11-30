---
name: equity-research
version: 0.1.0
capability_id: WX-WORK-S095
metadata:
  work:
    stableId: S095
    evalSuiteId: S095
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S095-equity-research.md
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
          const: offline-research-margin
        samples:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              revenue:
                anyOf:
                  - type: object
                    properties:
                      period:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      unit:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      ref:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      amount:
                        type: integer
                        minimum: -1000000000
                        maximum: 1000000000
                    required:
                      - period
                      - unit
                      - ref
                      - amount
                    additionalProperties: false
                  - type: "null"
              operatingIncome:
                anyOf:
                  - type: object
                    properties:
                      period:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      unit:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      ref:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      amount:
                        type: integer
                        minimum: -1000000000
                        maximum: 1000000000
                    required:
                      - period
                      - unit
                      - ref
                      - amount
                    additionalProperties: false
                  - type: "null"
            required:
              - id
              - revenue
              - operatingIncome
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - samples
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        samples:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              revenueRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              operatingIncomeRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              marginBps:
                anyOf:
                  - type: number
                    minimum: -10000000000000
                    maximum: 10000000000000
                  - type: "null"
              status:
                type: string
                enum:
                  - calculated
                  - missing-data
                  - basis-mismatch
                  - invalid-revenue
            required:
              - id
              - revenueRef
              - operatingIncomeRef
              - marginBps
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - samples
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S095 offline historical research margin

Call check(input) in scripts/check.cjs to calculate signed historical operating margin for synthetic samples.

Retain both source references and calculate ratios only on matching period and unit bases.
