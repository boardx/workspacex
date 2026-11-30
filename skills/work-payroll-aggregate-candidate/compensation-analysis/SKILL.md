---
name: compensation-analysis
version: 0.1.0
capability_id: WX-WORK-S135
metadata:
  work:
    stableId: S135
    evalSuiteId: S135
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S135-compensation-analysis.md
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
          const: offline-aggregate-documentation
        period:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        currency:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        reportedCount:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 100000
            - type: "null"
        reportedTotalMinor:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 1000000000
            - type: "null"
        rows:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              period:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              currency:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              count:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 100000
                  - type: "null"
              totalMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
            required:
              - id
              - period
              - currency
              - count
              - totalMinor
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - period
        - currency
        - reportedCount
        - reportedTotalMinor
        - rows
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        rowIssues:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              issues:
                type: array
                items:
                  type: string
                  enum:
                    - basis-mismatch
                    - missing-count
                    - missing-total
                    - nonzero-total-with-no-count
                minItems: 1
                maxItems: 3
            required:
              - id
              - issues
            additionalProperties: false
          maxItems: 24
        expectedCount:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 2400000
            - type: "null"
        expectedTotalMinor:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 24000000000
            - type: "null"
        status:
          type: string
          enum:
            - matches-reported
            - discrepancy
            - needs-review
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - rowIssues
        - expectedCount
        - expectedTotalMinor
        - status
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S135 offline aggregate documentation reconciliation

Call reconcile(input) in scripts/reconcile.cjs to check synthetic aggregate report arithmetic.

Return missing values and basis mismatches without adjudicating compensation.
