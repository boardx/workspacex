---
name: three-statement-model
version: 0.1.0
capability_id: WX-WORK-S087
metadata:
  work:
    stableId: S087
    evalSuiteId: S087
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S087-three-statement-model.md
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
          const: historical-statement-reconciliation
        openingCash:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        operatingCashFlow:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        investingCashFlow:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        financingCashFlow:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        incomeStatementProfit:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        equityStatementProfit:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        closingCash:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        totalAssets:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        totalLiabilities:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
        totalEquity:
          anyOf:
            - type: integer
              minimum: -100000000000
              maximum: 100000000000
            - type: "null"
      required:
        - syntheticOnly
        - scope
        - openingCash
        - operatingCashFlow
        - investingCashFlow
        - financingCashFlow
        - incomeStatementProfit
        - equityStatementProfit
        - closingCash
        - totalAssets
        - totalLiabilities
        - totalEquity
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: statement-reconciliation-draft
        status:
          type: string
          enum:
            - balanced
            - needs-review
            - incomplete
        checks:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                enum:
                  - cash-roll-forward
                  - profit-link
                  - balance-sheet
              expected:
                anyOf:
                  - type: integer
                  - type: "null"
              reported:
                anyOf:
                  - type: integer
                    minimum: -100000000000
                    maximum: 100000000000
                  - type: "null"
              difference:
                anyOf:
                  - type: integer
                  - type: "null"
              state:
                type: string
                enum:
                  - matches
                  - differs
                  - missing
            required:
              - id
              - expected
              - reported
              - difference
              - state
            additionalProperties: false
          minItems: 3
          maxItems: 3
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - scope
        - status
        - checks
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S087 offline three-statement reconciliation

Call reconcile(input) in scripts/reconcile.cjs to cross-check synthetic historical statement values in integer minor units.

Keep reconciliation discrepancies and unknowns explicit. The draft contains no forecasts, approvals or credit conclusions.
