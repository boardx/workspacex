---
name: design-system
version: 0.1.0
capability_id: WX-WORK-S077
metadata:
  work:
    stableId: S077
    evalSuiteId: S077
    domain: Product & Design
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S077-design-system.md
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
          const: declared-design-tokens
        tokens:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              family:
                type: string
                enum:
                  - color
                  - space
                  - type-scale
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              value:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: literal
                      text:
                        type: string
                        minLength: 1
                        maxLength: 40
                    required:
                      - kind
                      - text
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: alias
                      target:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                    required:
                      - kind
                      - target
                    additionalProperties: false
            required:
              - id
              - family
              - evidenceRef
              - value
            additionalProperties: false
          minItems: 1
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - tokens
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        tokens:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              family:
                type: string
                enum:
                  - color
                  - space
                  - type-scale
              path:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                minItems: 1
                maxItems: 33
              evidenceRefs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 32
              resolved:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 40
                  - type: "null"
              state:
                type: string
                enum:
                  - resolved
                  - missing-target
                  - type-mismatch
                  - cyclic
                  - invalid-literal
                  - missing-evidence
            required:
              - id
              - family
              - path
              - evidenceRefs
              - resolved
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - tokens
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S077 offline token graph review

Call inspect(input) in scripts/inspect.cjs to resolve declarations in synthetic design token graphs.

Report unresolved references, cycles, type mismatches and missing evidence for human review.
