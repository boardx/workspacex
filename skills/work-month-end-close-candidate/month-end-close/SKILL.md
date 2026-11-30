---
name: month-end-close
version: 0.1.0
capability_id: WX-WORK-S084
metadata:
  work:
    stableId: S084
    evalSuiteId: S084
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S084-month-end-close.md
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
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        evidence:
          type: array
          items:
            type: object
            properties:
              check:
                type: string
                enum:
                  - bank-reconciliation
                  - subledger-tie-out
                  - cutoff-review
                  - journal-review
              evidenceId:
                type: string
                minLength: 1
                maxLength: 100
              period:
                type: string
                pattern: ^\d{4}-(0[1-9]|1[0-2])$
              openExceptionCount:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 100000
                  - type: "null"
            required:
              - check
              - evidenceId
              - period
              - openExceptionCount
            additionalProperties: false
          maxItems: 80
      required:
        - syntheticOnly
        - period
        - evidence
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        scope:
          type: string
          const: month-end-evidence-checklist
        validation:
          type: string
          enum:
            - ready-for-human-review
            - needs-evidence-or-resolution
        requiresHumanDecision:
          type: boolean
          const: true
        summary:
          type: string
          minLength: 1
          maxLength: 160
        checks:
          type: array
          items:
            type: object
            properties:
              check:
                type: string
                enum:
                  - bank-reconciliation
                  - subledger-tie-out
                  - cutoff-review
                  - journal-review
              state:
                type: string
                enum:
                  - evidence-ready
                  - missing
                  - stale
                  - unknown
                  - conflicting
                  - open-exceptions
              currentEvidenceIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
              staleEvidenceIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
              openExceptionCount:
                anyOf:
                  - type: integer
                    minimum: 0
                  - type: "null"
              proposedAction:
                type: string
                enum:
                  - review-evidence
                  - obtain-current-evidence
                  - clarify-open-count
                  - reconcile-conflicting-counts
                  - resolve-open-exceptions
            required:
              - check
              - state
              - currentEvidenceIds
              - staleEvidenceIds
              - openExceptionCount
              - proposedAction
            additionalProperties: false
          minItems: 4
          maxItems: 4
        riskFlags:
          type: array
          items:
            type: object
            properties:
              check:
                type: string
                enum:
                  - bank-reconciliation
                  - subledger-tie-out
                  - cutoff-review
                  - journal-review
              state:
                type: string
                enum:
                  - missing
                  - stale
                  - unknown
                  - conflicting
                  - open-exceptions
            required:
              - check
              - state
            additionalProperties: false
          maxItems: 4
      required:
        - period
        - scope
        - validation
        - requiresHumanDecision
        - summary
        - checks
        - riskFlags
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S084 month-end evidence checklist

Call checklist(input) in scripts/checklist.cjs with synthetic close-control observations.

Retain evidence IDs and distinguish missing, stale, unknown, conflicting and positive exception counts. Return the checklist for human review.
