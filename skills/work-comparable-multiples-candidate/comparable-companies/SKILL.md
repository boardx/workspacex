---
name: comparable-companies
version: 0.1.0
capability_id: WX-WORK-S089
metadata:
  work:
    stableId: S089
    evalSuiteId: S089
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S089-comparable-companies.md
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
          const: offline-comparable-multiples
        currency:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        window:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        peers:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              currency:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              window:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              enterpriseValue:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
              revenue:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
            required:
              - id
              - currency
              - window
              - enterpriseValue
              - revenue
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - currency
        - window
        - peers
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        peers:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              multiple:
                anyOf:
                  - type: number
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
              status:
                type: string
                enum:
                  - calculated
                  - basis-mismatch
                  - missing-data
                  - invalid-amount
            required:
              - id
              - multiple
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 24
        median:
          anyOf:
            - type: number
              minimum: 0
              maximum: 1000000000
            - type: "null"
        includedCount:
          type: integer
          minimum: 0
          maximum: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - peers
        - median
        - includedCount
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S089 offline synthetic comparable multiples

Call compare(input) in scripts/compare.cjs to calculate a median for eligible synthetic observations.

Require matching basis and report empty, missing or invalid measurements.
