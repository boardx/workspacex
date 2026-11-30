---
name: performance-review
version: 0.1.0
capability_id: WX-WORK-S134
metadata:
  work:
    stableId: S134
    evalSuiteId: S134
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S134-performance-review.md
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
          const: offline-review-template
        phases:
          type: array
          items:
            type: object
            properties:
              phase:
                type: string
                enum:
                  - evidence-review
                  - discussion
                  - correction-window
                  - record-review
              guideRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - phase
              - guideRef
            additionalProperties: false
          maxItems: 12
      required:
        - syntheticOnly
        - scope
        - phases
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        checks:
          type: array
          items:
            type: object
            properties:
              phase:
                type: string
                enum:
                  - evidence-review
                  - discussion
                  - correction-window
                  - record-review
              position:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 11
                  - type: "null"
              guideRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              state:
                type: string
                enum:
                  - present
                  - missing
                  - uncited
                  - out-of-order
            required:
              - phase
              - position
              - guideRef
              - state
            additionalProperties: false
          minItems: 4
          maxItems: 4
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - checks
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S134 offline review agenda

Call review(input) in scripts/review.cjs to review a generic synthetic agenda.

Identify absent, uncited or out-of-order phases in a blank template.
