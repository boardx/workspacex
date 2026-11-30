---
name: research-synthesis
version: 0.1.0
capability_id: WX-WORK-S004
metadata:
  work:
    stableId: S004
    evalSuiteId: S004
    domain: Shared / Universal
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S004-research-synthesis.md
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
          const: offline-study-synthesis
        questions:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          minItems: 1
          maxItems: 24
        observations:
          type: array
          items:
            type: object
            properties:
              question:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              sourceRef:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              sourceFamily:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              result:
                type: string
                enum:
                  - supports
                  - contradicts
                  - inconclusive
            required:
              - question
              - sourceRef
              - sourceFamily
              - result
            additionalProperties: false
          maxItems: 60
      required:
        - syntheticOnly
        - scope
        - questions
        - observations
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
              question:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              status:
                type: string
                enum:
                  - converges
                  - one-family
                  - contested
                  - contrary-only
                  - inconclusive
                  - missing
              supportingFamilies:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 60
              contraryFamilies:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 60
              references:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 60
            required:
              - question
              - status
              - supportingFamilies
              - contraryFamilies
              - references
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S004 offline study evidence synthesis

Call synthesize(input) in scripts/synthesize.cjs to compare synthetic source families.

Surface supporting, contradictory and inconclusive evidence for human review.
