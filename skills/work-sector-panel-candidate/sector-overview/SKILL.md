---
name: sector-overview
version: 0.1.0
capability_id: WX-WORK-S097
metadata:
  work:
    stableId: S097
    evalSuiteId: S097
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S097-sector-overview.md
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
          const: offline-sector-panel
        period:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        segments:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              period:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              weight:
                type: integer
                minimum: 1
                maximum: 10000
              rateBps:
                anyOf:
                  - type: integer
                    minimum: -100000
                    maximum: 100000
                  - type: "null"
            required:
              - id
              - period
              - weight
              - rateBps
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - period
        - segments
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        period:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        includedWeight:
          type: integer
          minimum: 0
          maximum: 240000
        weightedRateBps:
          anyOf:
            - type: number
              minimum: -100000
              maximum: 100000
            - type: "null"
        excluded:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              reason:
                type: string
                enum:
                  - period-mismatch
                  - unknown-rate
            required:
              - id
              - reason
            additionalProperties: false
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - period
        - includedWeight
        - weightedRateBps
        - excluded
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S097 offline synthetic sector panel summary

Call summarize(input) in scripts/summarize.cjs to compute a weighted synthetic panel result.

Report omitted segments and the observed same-period denominator.
