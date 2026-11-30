---
name: outreach
version: 2.0.0
capability_id: WX-WORK-S026
metadata:
  work:
    stableId: S026
    evalSuiteId: S026
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S026-outreach.md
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
          const: offline-outreach-readiness
        policy:
          type: string
          enum:
            - reviewable-fixture
            - blocked
            - unknown
        steps:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              day:
                type: integer
                minimum: 0
                maximum: 30
              channel:
                type: string
                enum:
                  - email
                  - message
              hookRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - day
              - channel
              - hookRef
            additionalProperties: false
          minItems: 1
          maxItems: 4
      required:
        - syntheticOnly
        - scope
        - policy
        - steps
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        steps:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              state:
                type: string
                enum:
                  - blocked
                  - unknown-policy
                  - missing-hook
                  - ready-for-human-review
            required:
              - id
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 4
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - steps
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S026 offline outreach sequence review

Call review(input) in scripts/review.cjs to check a synthetic sequence against a fixture policy state.

Preserve policy refusal and missing cited hooks. Return readiness for a human reviewer only.
