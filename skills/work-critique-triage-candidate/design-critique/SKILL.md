---
name: design-critique
version: 2.0.0
capability_id: WX-WORK-S075
metadata:
  work:
    stableId: S075
    evalSuiteId: S075
    domain: Product & Design
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S075-design-critique.md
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
          const: offline-design-observation-triage
        stage:
          type: string
          enum:
            - exploration
            - refinement
            - final
        observations:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              anchor:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              severity:
                type: integer
                minimum: 0
                maximum: 4
              kind:
                type: string
                enum:
                  - observed
                  - inferred
            required:
              - id
              - anchor
              - severity
              - kind
            additionalProperties: false
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - stage
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        stage:
          type: string
          enum:
            - exploration
            - refinement
            - final
        findings:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              anchor:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              severity:
                type: integer
                minimum: 0
                maximum: 4
              kind:
                type: string
                enum:
                  - observed
                  - inferred
            required:
              - id
              - anchor
              - severity
              - kind
            additionalProperties: false
          maxItems: 40
        deferred:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              anchor:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              severity:
                type: integer
                minimum: 0
                maximum: 4
              kind:
                type: string
                enum:
                  - observed
                  - inferred
            required:
              - id
              - anchor
              - severity
              - kind
            additionalProperties: false
          maxItems: 40
        hypotheses:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              anchor:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              severity:
                type: integer
                minimum: 0
                maximum: 4
              kind:
                type: string
                enum:
                  - observed
                  - inferred
            required:
              - id
              - anchor
              - severity
              - kind
            additionalProperties: false
          maxItems: 40
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - stage
        - findings
        - deferred
        - hypotheses
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S075 offline design observation triage

Call triage(input) in scripts/triage.cjs to route ordinary, synthetic observations by stage.

Preserve deferred items and keep inferred issues distinct from observations.
