---
name: ai-search-optimization
version: 0.1.0
capability_id: WX-WORK-S048
metadata:
  work:
    stableId: S048
    evalSuiteId: S048
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S048-ai-search-optimization.md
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
          const: offline-short-answer-readiness
        answers:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              proposedAnswer:
                type: string
                minLength: 1
                maxLength: 1200
              citation:
                anyOf:
                  - type: object
                    properties:
                      sourceId:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      revision:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 1200
                    required:
                      - sourceId
                      - revision
                      - quote
                    additionalProperties: false
                  - type: "null"
            required:
              - id
              - proposedAnswer
              - citation
            additionalProperties: false
          minItems: 1
          maxItems: 24
        sources:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              revision:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              excerpt:
                type: string
                minLength: 1
                maxLength: 1200
            required:
              - id
              - revision
              - excerpt
            additionalProperties: false
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - answers
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        answers:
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
                  - quote-verified
                  - missing-citation
                  - unknown-source
                  - revision-mismatch
                  - quote-mismatch
              source:
                anyOf:
                  - type: object
                    properties:
                      id:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      revision:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                    required:
                      - id
                      - revision
                    additionalProperties: false
                  - type: "null"
              offset:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1199
                  - type: "null"
            required:
              - id
              - state
              - source
              - offset
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - answers
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S048 offline short-answer source checks

Call check(input) in scripts/check.cjs with bounded synthetic answer and source excerpts.

Verify exact quote location in the declared source revision for human review.
