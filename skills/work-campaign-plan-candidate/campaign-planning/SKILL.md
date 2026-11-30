---
name: campaign-planning
version: 0.1.0
capability_id: WX-WORK-S041
metadata:
  work:
    stableId: S041
    evalSuiteId: S041
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S041-campaign-planning.md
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
          const: offline-campaign-plan
        budgetMinor:
          type: integer
          minimum: 0
          maximum: 1000000000
        targetDays:
          type: integer
          minimum: 1
          maximum: 500
        phases:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              durationDays:
                type: integer
                minimum: 1
                maximum: 30
              estimatedCostMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
              dependsOn:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 20
            required:
              - id
              - durationDays
              - estimatedCostMinor
              - dependsOn
            additionalProperties: false
          minItems: 1
          maxItems: 20
      required:
        - syntheticOnly
        - scope
        - budgetMinor
        - targetDays
        - phases
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        phaseWindows:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              startDay:
                type: integer
                minimum: 0
              endDayExclusive:
                type: integer
                exclusiveMinimum: 0
            required:
              - id
              - startDay
              - endDayExclusive
            additionalProperties: false
          minItems: 1
          maxItems: 20
        totalDays:
          type: integer
          exclusiveMinimum: 0
        knownCostMinor:
          type: integer
          minimum: 0
        status:
          type: string
          enum:
            - needs-revision
            - needs-cost-input
            - ready-for-review
        missingCosts:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 20
        exceedsBudget:
          type: boolean
        exceedsTargetDays:
          type: boolean
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - phaseWindows
        - totalDays
        - knownCostMinor
        - status
        - missingCosts
        - exceedsBudget
        - exceedsTargetDays
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S041 offline campaign phase plan

Call plan(input) in scripts/plan.cjs to compute campaign phase windows and the known budget floor from synthetic data.

Report target overflow and missing estimates in the draft. Execution, scheduling and external communication are out of scope.
