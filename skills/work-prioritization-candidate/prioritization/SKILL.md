---
name: prioritization
version: 1.0.1
capability_id: WX-WORK-S068
metadata:
  work:
    stableId: S068
    evalSuiteId: S068
    domain: Product
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S068-prioritization.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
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
        candidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 80
              impact:
                type: object
                properties:
                  value:
                    type: integer
                    minimum: 1
                    maximum: 10
                  source:
                    type: string
                    enum:
                      - estimate
                      - assumed
                required:
                  - value
                  - source
                additionalProperties: false
              confidence:
                type: object
                properties:
                  value:
                    type: integer
                    minimum: 1
                    maximum: 10
                  source:
                    type: string
                    enum:
                      - estimate
                      - assumed
                required:
                  - value
                  - source
                additionalProperties: false
              ease:
                type: object
                properties:
                  value:
                    type: integer
                    minimum: 1
                    maximum: 10
                  source:
                    type: string
                    enum:
                      - estimate
                      - assumed
                required:
                  - value
                  - source
                additionalProperties: false
            required:
              - candidateId
              - impact
              - confidence
            additionalProperties: false
          minItems: 2
          maxItems: 150
      required:
        - syntheticOnly
        - candidates
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        status:
          type: string
          const: proposed
        scope:
          type: string
          const: ice-scoring-only
        scores:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
              confidenceUsed:
                type: integer
                minimum: 1
                maximum: 10
              score:
                type: object
                properties:
                  value:
                    type: number
                  display:
                    type: string
                    const: band-only
                required:
                  - value
                  - display
                additionalProperties: false
            required:
              - candidateId
              - confidenceUsed
              - score
            additionalProperties: false
        unestimated:
          type: array
          items:
            type: string
      required:
        - status
        - scope
        - scores
        - unestimated
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S068 synthetic ICE scoring candidate

Validate the synthetic input and call scoreIce(input) in scripts/rank.cjs.

Return input-order audit scores only. Use the supplied factors, cap assumed confidence, and omit candidates with missing ease from scoring.

The supplied factors are synthetic estimates. This preview does not assign bands, select work, or write to projects.
