---
name: brand-guidelines
version: 0.1.0
capability_id: WX-WORK-S046
metadata:
  work:
    stableId: S046
    evalSuiteId: S046
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S046-brand-guidelines.md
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
          const: offline-brand-copy-review
        copy:
          anyOf:
            - type: string
              maxLength: 2000
            - type: "null"
        rules:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              term:
                type: string
                pattern: "^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$"
                maxLength: 80
              mode:
                type: string
                enum:
                  - required
                  - prohibited
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - term
              - mode
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 30
      required:
        - syntheticOnly
        - scope
        - copy
        - rules
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        findings:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              matches:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 2000
                  - type: "null"
              status:
                type: string
                enum:
                  - as-specified
                  - needs-revision
                  - missing-copy
                  - missing-guideline-evidence
            required:
              - id
              - evidenceRef
              - matches
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 30
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S046 offline brand copy review

Call check(input) in scripts/check.cjs to apply evidence-backed exact-case term rules to synthetic copy.

Report whole-term frequency, missing source and rule violations for human review.
