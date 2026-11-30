---
name: accessibility-review
version: 0.1.0
capability_id: WX-WORK-S078
metadata:
  work:
    stableId: S078
    evalSuiteId: S078
    domain: Product & Design
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S078-accessibility-review.md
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
          const: declared-srgb-contrast
        observations:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              foreground:
                anyOf:
                  - type: string
                    pattern: ^#[a-fA-F0-9]{6}$
                  - type: "null"
              background:
                anyOf:
                  - type: string
                    pattern: ^#[a-fA-F0-9]{6}$
                  - type: "null"
              requiredRatio:
                type: number
                minimum: 1
                maximum: 21
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - foreground
              - background
              - requiredRatio
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 32
      required:
        - syntheticOnly
        - scope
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
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              requiredRatio:
                type: number
                minimum: 1
                maximum: 21
              measuredRatio:
                anyOf:
                  - type: number
                    minimum: 1
                    maximum: 21
                  - type: "null"
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              state:
                type: string
                enum:
                  - meets-threshold
                  - below-threshold
                  - missing-evidence
            required:
              - id
              - requiredRatio
              - measuredRatio
              - evidenceRef
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - checks
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S078 offline contrast review

Call contrast(input) in scripts/contrast.cjs to compare declared opaque sRGB pairs with the supplied thresholds.

Retain observation evidence and flag missing measurements. The artifact covers only submitted color pairs.
