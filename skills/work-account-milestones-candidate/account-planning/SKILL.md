---
name: account-planning
version: 2.0.0
capability_id: WX-WORK-S023
metadata:
  work:
    stableId: S023
    evalSuiteId: S023
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S023-account-planning.md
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
          const: offline-account-milestone-review
        milestones:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              roleRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              dependsOn:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 24
              complete:
                type: boolean
            required:
              - id
              - roleRef
              - dependsOn
              - complete
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - milestones
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        milestones:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              incompleteDependencies:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 24
              status:
                type: string
                enum:
                  - ready-for-review
                  - missing-role
                  - blocked
                  - complete
                  - completion-conflict
            required:
              - id
              - incompleteDependencies
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - milestones
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S023 offline account milestone review

Call review(input) in scripts/review.cjs to check a synthetic milestone graph.

Report open prerequisites and role evidence gaps without updating account plans.
