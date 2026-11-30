---
name: schema-optimization
version: 0.1.0
capability_id: WX-WORK-S050
metadata:
  work:
    stableId: S050
    evalSuiteId: S050
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S050-schema-optimization.md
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
          const: offline-structured-field-review
        rules:
          type: array
          items:
            type: object
            properties:
              field:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              type:
                type: string
                enum:
                  - text
                  - number
                  - boolean
              required:
                type: boolean
            required:
              - field
              - type
              - required
            additionalProperties: false
          minItems: 1
          maxItems: 32
        observations:
          type: array
          items:
            type: object
            properties:
              field:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              value:
                anyOf:
                  - type: string
                    maxLength: 200
                  - type: number
                  - type: boolean
                  - type: "null"
            required:
              - field
              - value
            additionalProperties: false
          maxItems: 48
      required:
        - syntheticOnly
        - scope
        - rules
        - observations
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
              field:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              expectedType:
                type: string
                enum:
                  - text
                  - number
                  - boolean
              observedType:
                anyOf:
                  - type: string
                    enum:
                      - text
                      - number
                      - boolean
                  - type: "null"
              status:
                type: string
                enum:
                  - matches
                  - wrong-type
                  - required-missing
                  - optional-missing
                  - empty-text
            required:
              - field
              - expectedType
              - observedType
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 32
        undeclared:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
          maxItems: 48
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - checks
        - undeclared
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S050 offline structured field review

Call review(input) in scripts/review.cjs for a static synthetic declaration and observation comparison.

Distinguish missing, empty, wrongly typed and undeclared fields in a human review draft.
