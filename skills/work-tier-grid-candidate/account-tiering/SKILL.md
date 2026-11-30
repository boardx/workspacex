---
name: account-tiering
version: 2.0.0
capability_id: WX-WORK-S022
metadata:
  work:
    stableId: S022
    evalSuiteId: S022
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S022-account-tiering.md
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
          const: offline-company-tier-grid
        fit:
          type: array
          items:
            type: object
            properties:
              weight:
                type: integer
                minimum: 1
                maximum: 10
              points:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 10
                  - type: "null"
            required:
              - weight
              - points
            additionalProperties: false
          minItems: 1
          maxItems: 10
        engagement:
          type: array
          items:
            type: object
            properties:
              weight:
                type: integer
                minimum: 1
                maximum: 10
              points:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 10
                  - type: "null"
            required:
              - weight
              - points
            additionalProperties: false
          minItems: 1
          maxItems: 10
        hardDisqualification:
          type: boolean
      required:
        - syntheticOnly
        - scope
        - fit
        - engagement
        - hardDisqualification
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        fit:
          type: object
          properties:
            score:
              anyOf:
                - type: number
                  minimum: 0
                  maximum: 10
                - type: "null"
            availableWeight:
              type: integer
              minimum: 0
              maximum: 10
          required:
            - score
            - availableWeight
          additionalProperties: false
        engagement:
          type: object
          properties:
            score:
              anyOf:
                - type: number
                  minimum: 0
                  maximum: 10
                - type: "null"
            availableWeight:
              type: integer
              minimum: 0
              maximum: 10
          required:
            - score
            - availableWeight
          additionalProperties: false
        tier:
          type: string
          enum:
            - A
            - B
            - C
            - deprioritize
            - unscorable
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - fit
        - engagement
        - tier
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S022 offline company tier grid

Call classify(input) in scripts/classify.cjs to apply the bounded two-axis synthetic tier grid.

Report the normalized score, usable weight, and tier for human review.
