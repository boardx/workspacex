---
name: investment-memo
version: 0.1.0
capability_id: WX-WORK-S098
metadata:
  work:
    stableId: S098
    evalSuiteId: S098
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S098-investment-memo.md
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
          const: offline-memo-readiness
        citations:
          type: array
          items:
            type: object
            properties:
              section:
                type: string
                enum:
                  - thesis
                  - risk
                  - assumptions
                  - countercase
              ref:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              stance:
                type: string
                enum:
                  - present
                  - conflicting
            required:
              - section
              - ref
              - stance
            additionalProperties: false
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - citations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        sections:
          type: array
          items:
            type: object
            properties:
              section:
                type: string
                enum:
                  - thesis
                  - risk
                  - assumptions
                  - countercase
              refs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 40
              state:
                type: string
                enum:
                  - cited
                  - missing
                  - needs-reconciliation
            required:
              - section
              - refs
              - state
            additionalProperties: false
          minItems: 4
          maxItems: 4
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - sections
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S098 offline investment memo evidence readiness

Call check(input) in scripts/check.cjs to inventory annotated synthetic memo citations.

Report missing and conflicting evidence by fixed section for human review.
