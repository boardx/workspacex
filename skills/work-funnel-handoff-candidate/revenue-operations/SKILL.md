---
name: revenue-operations
version: 0.1.0
capability_id: WX-WORK-S038
metadata:
  work:
    stableId: S038
    evalSuiteId: S038
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S038-revenue-operations.md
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
          const: offline-funnel-handoffs
        window:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        handoffs:
          type: array
          items:
            type: object
            properties:
              fromStage:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              toStage:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              sent:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              received:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - fromStage
              - toStage
              - sent
              - received
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - window
        - handoffs
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        window:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        handoffs:
          type: array
          items:
            type: object
            properties:
              fromStage:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              toStage:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              delta:
                anyOf:
                  - type: integer
                    minimum: -1000000
                    maximum: 1000000
                  - type: "null"
              state:
                type: string
                enum:
                  - reconciled
                  - receipts-below-sends
                  - receipts-above-sends
                  - missing-evidence
            required:
              - fromStage
              - toStage
              - evidenceRef
              - delta
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - window
        - handoffs
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S038 offline funnel handoff reconciliation

Call reconcile(input) in scripts/reconcile.cjs with same-window aggregate synthetic handoffs.

Return signed receipt differences while preserving unknown evidence.
