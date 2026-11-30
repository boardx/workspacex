---
name: fund-administration
version: 0.1.0
capability_id: WX-WORK-S100
metadata:
  work:
    stableId: S100
    evalSuiteId: S100
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S100-fund-administration.md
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
          const: offline-fund-unit-reconciliation
        period:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        openingUnits:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 1000000000
            - type: "null"
        closingUnits:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 1000000000
            - type: "null"
        movements:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              kind:
                type: string
                enum:
                  - issued
                  - redeemed
              units:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - kind
              - units
              - evidenceRef
            additionalProperties: false
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - period
        - openingUnits
        - closingUnits
        - movements
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        period:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        reportedClosingUnits:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 1000000000
            - type: "null"
        expectedClosingUnits:
          anyOf:
            - type: integer
              minimum: -32000000000
              maximum: 33000000000
            - type: "null"
        deltaUnits:
          anyOf:
            - type: integer
              minimum: -33000000000
              maximum: 33000000000
            - type: "null"
        missingMovementIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 32
        status:
          type: string
          enum:
            - matched
            - discrepancy
            - incomplete
            - invalid-negative-balance
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - period
        - reportedClosingUnits
        - expectedClosingUnits
        - deltaUnits
        - missingMovementIds
        - status
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S100 offline fund unit reconciliation

Call reconcile(input) in scripts/reconcile.cjs with synthetic unit balances and movement evidence.

Return period unit reconciliation and evidence gaps for human review.
