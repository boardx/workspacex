---
name: reconciliation
version: 0.1.0
capability_id: WX-WORK-S083
metadata:
  work:
    stableId: S083
    evalSuiteId: S083
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S083-reconciliation.md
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
        currency:
          type: string
          enum:
            - CNY
            - USD
        ledger:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                minLength: 1
                maxLength: 80
              minorUnits:
                anyOf:
                  - type: integer
                    minimum: -1000000000000
                    maximum: 1000000000000
                  - type: "null"
              evidenceRef:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - key
              - minorUnits
              - evidenceRef
            additionalProperties: false
          maxItems: 100
        statement:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                minLength: 1
                maxLength: 80
              minorUnits:
                anyOf:
                  - type: integer
                    minimum: -1000000000000
                    maximum: 1000000000000
                  - type: "null"
              evidenceRef:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - key
              - minorUnits
              - evidenceRef
            additionalProperties: false
          maxItems: 100
      required:
        - syntheticOnly
        - currency
        - ledger
        - statement
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: exact-key-reconciliation
        currency:
          type: string
          enum:
            - CNY
            - USD
        rows:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - matched
                  - mismatch
                  - unknown
                  - missing-ledger
                  - missing-statement
              deltaMinorUnits:
                anyOf:
                  - type: integer
                  - type: "null"
              ledgerEvidence:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: "null"
              statementEvidence:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: "null"
            required:
              - key
              - status
              - deltaMinorUnits
              - ledgerEvidence
              - statementEvidence
            additionalProperties: false
        requiresReview:
          type: boolean
          const: true
      required:
        - scope
        - currency
        - rows
        - requiresReview
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S083 reconciliation synthetic candidate

Use the structured synthetic fixture and call check(input) in scripts/check.cjs.

Match one same-currency ledger row and statement row per exact key. Keep missing and unknown amounts distinct.

Retain human review. Do not approve, publish, or write to sources.
