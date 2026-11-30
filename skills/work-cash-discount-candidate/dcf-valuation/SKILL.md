---
name: dcf-valuation
version: 0.1.0
capability_id: WX-WORK-S088
metadata:
  work:
    stableId: S088
    evalSuiteId: S088
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S088-dcf-valuation.md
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
          const: offline-discounted-cash-flow
        periods:
          type: array
          items:
            type: object
            properties:
              period:
                type: integer
                minimum: 1
                maximum: 16
              cashFlowMinor:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
              discountBps:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 10000
                  - type: "null"
            required:
              - period
              - cashFlowMinor
              - discountBps
            additionalProperties: false
          minItems: 1
          maxItems: 16
      required:
        - syntheticOnly
        - scope
        - periods
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        periods:
          type: array
          items:
            type: object
            properties:
              period:
                type: integer
                minimum: 1
                maximum: 16
              presentValueMinor:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
            required:
              - period
              - presentValueMinor
            additionalProperties: false
          minItems: 1
          maxItems: 16
        totalPresentValueMinor:
          anyOf:
            - type: integer
              minimum: -16000000000
              maximum: 16000000000
            - type: "null"
        missingPeriods:
          type: array
          items:
            type: integer
            minimum: 1
            maximum: 16
          maxItems: 16
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - periods
        - totalPresentValueMinor
        - missingPeriods
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S088 offline synthetic discounted cash flow

Call calculate(input) in scripts/calculate.cjs with explicit synthetic cash flow and discount factors.

Return rounded period values and suppress the total when any period is unknown.
