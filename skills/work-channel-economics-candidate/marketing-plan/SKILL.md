---
name: marketing-plan
version: 0.1.0
capability_id: WX-WORK-S039
metadata:
  work:
    stableId: S039
    evalSuiteId: S039
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S039-marketing-plan.md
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
          const: offline-channel-economics
        budgetMinor:
          type: integer
          minimum: 0
          maximum: 1000000000
        efficiencyCeilingMinor:
          type: integer
          minimum: 0
          maximum: 1000000000
        channels:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              plannedSpendMinor:
                type: integer
                minimum: 0
                maximum: 1000000000
              projectedConversions:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              assumptionRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - plannedSpendMinor
              - projectedConversions
              - assumptionRef
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - budgetMinor
        - efficiencyCeilingMinor
        - channels
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        plannedSpendMinor:
          type: integer
          minimum: 0
          maximum: 24000000000
        budgetRemainingMinor:
          type: integer
          minimum: -24000000000
          maximum: 1000000000
        channels:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              assumptionRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              costPerConversionMinor:
                anyOf:
                  - type: number
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
              status:
                type: string
                enum:
                  - within-ceiling
                  - above-ceiling
                  - no-projected-conversions
                  - missing-assumption
            required:
              - id
              - assumptionRef
              - costPerConversionMinor
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - plannedSpendMinor
        - budgetRemainingMinor
        - channels
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S039 offline marketing channel economics

Call evaluate(input) in scripts/evaluate.cjs to compare proposed channel spend and conversion assumptions.

Keep missing assumptions and a documented forecast of zero separately identifiable. The output is only a review draft.
