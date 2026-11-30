---
name: profile-onboarding
version: 0.1.0
capability_id: WX-WORK-S001
metadata:
  work:
    stableId: S001
    evalSuiteId: S001
    domain: Shared / Universal
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S001-profile-onboarding.md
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
          const: offline-profile-onboarding
        preferences:
          type: array
          items:
            type: object
            properties:
              field:
                type: string
                enum:
                  - language
                  - focus
                  - output-format
              value:
                type: string
                pattern: ^[A-Za-z0-9][A-Za-z0-9-]{0,39}$
              source:
                type: string
                enum:
                  - self-declared
                  - template
              ref:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
            required:
              - field
              - value
              - source
              - ref
            additionalProperties: false
          maxItems: 16
      required:
        - syntheticOnly
        - scope
        - preferences
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        preferences:
          type: array
          items:
            type: object
            properties:
              field:
                type: string
                enum:
                  - language
                  - focus
                  - output-format
              state:
                type: string
                enum:
                  - confirmed-input
                  - suggestion-only
                  - conflicting
                  - missing
              value:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9-]{0,39}$
                  - type: "null"
              refs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 16
            required:
              - field
              - state
              - value
              - refs
            additionalProperties: false
          minItems: 3
          maxItems: 3
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - preferences
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S001 offline profile readiness

Call prepare(input) in scripts/prepare.cjs to reconcile synthetic onboarding preferences.

Distinguish declared selections, template suggestions and unresolved alternatives.
