---
name: earnings-preview
version: 0.1.0
capability_id: WX-WORK-S096
metadata:
  work:
    stableId: S096
    evalSuiteId: S096
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S096-earnings-preview.md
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
          const: offline-earnings-preview
        metrics:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              prior:
                anyOf:
                  - type: object
                    properties:
                      value:
                        type: integer
                        minimum: -1000000000
                        maximum: 1000000000
                      unit:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      basis:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      ref:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                    required:
                      - value
                      - unit
                      - basis
                      - ref
                    additionalProperties: false
                  - type: "null"
              scenario:
                anyOf:
                  - type: object
                    properties:
                      value:
                        type: integer
                        minimum: -1000000000
                        maximum: 1000000000
                      unit:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      basis:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                      ref:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                    required:
                      - value
                      - unit
                      - basis
                      - ref
                    additionalProperties: false
                  - type: "null"
            required:
              - id
              - prior
              - scenario
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - metrics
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
              priorRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              scenarioRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              variance:
                anyOf:
                  - type: integer
                    minimum: -2000000000
                    maximum: 2000000000
                  - type: "null"
              status:
                type: string
                enum:
                  - comparable
                  - basis-mismatch
                  - needs-data
            required:
              - id
              - priorRef
              - scenarioRef
              - variance
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - checks
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S096 offline earnings assumptions comparison

Call compare(input) in scripts/compare.cjs to check supplied synthetic assumptions against prior-period figures.

Retain evidence and calculate signed differences only on matching bases.
