---
name: org-planning
version: 0.1.0
capability_id: WX-WORK-S139
metadata:
  work:
    stableId: S139
    evalSuiteId: S139
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S139-org-planning.md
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
          const: offline-unit-responsibilities
        processes:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          minItems: 1
          maxItems: 24
        units:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          minItems: 1
          maxItems: 24
        responsibilities:
          type: array
          items:
            type: object
            properties:
              process:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              unit:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              role:
                type: string
                enum:
                  - accountable
                  - executor
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - process
              - unit
              - role
              - evidenceRef
            additionalProperties: false
          maxItems: 72
      required:
        - syntheticOnly
        - scope
        - processes
        - units
        - responsibilities
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        processes:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              accountableUnits:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 24
              executionUnits:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 24
              issues:
                type: array
                items:
                  type: string
                  enum:
                    - missing-accountable-unit
                    - multiple-accountable-units
                    - missing-execution-unit
                    - uncited-responsibility
                maxItems: 4
            required:
              - id
              - accountableUnits
              - executionUnits
              - issues
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - processes
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S139 offline unit responsibility coverage

Call review(input) in scripts/review.cjs to reconcile declared process-to-unit responsibilities.

Report missing or ambiguous responsibility evidence without assigning units or people.
