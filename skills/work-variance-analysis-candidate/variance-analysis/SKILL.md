---
name: variance-analysis
version: 0.1.0
capability_id: WX-WORK-S085
metadata:
  work:
    stableId: S085
    evalSuiteId: S085
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S085-variance-analysis.md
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
        currency:
          type: string
          enum:
            - CNY
            - USD
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        baselineKind:
          type: string
          enum:
            - budget
            - forecast
        rows:
          type: array
          items:
            type: object
            properties:
              sku:
                type: string
                minLength: 1
                maxLength: 80
              actual:
                type: object
                properties:
                  unitPriceMinor:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 100000000
                      - type: "null"
                  units:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000
                      - type: "null"
                  evidenceRef:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - unitPriceMinor
                  - units
                  - evidenceRef
                additionalProperties: false
              baseline:
                type: object
                properties:
                  unitPriceMinor:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 100000000
                      - type: "null"
                  units:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000
                      - type: "null"
                  evidenceRef:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - unitPriceMinor
                  - units
                  - evidenceRef
                additionalProperties: false
            required:
              - sku
              - actual
              - baseline
            additionalProperties: false
          minItems: 1
          maxItems: 100
      required:
        - syntheticOnly
        - currency
        - period
        - baselineKind
        - rows
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: price-volume-bridge-only
        currency:
          type: string
          enum:
            - CNY
            - USD
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        baselineKind:
          type: string
          enum:
            - budget
            - forecast
        requiresReview:
          type: boolean
          const: true
        rows:
          type: array
          items:
            type: object
            properties:
              sku:
                type: string
                minLength: 1
                maxLength: 80
              actualEvidence:
                type: string
                minLength: 1
                maxLength: 80
              baselineEvidence:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - reconciled
                  - unknown
              actualMinor:
                anyOf:
                  - type: integer
                  - type: "null"
              baselineMinor:
                anyOf:
                  - type: integer
                  - type: "null"
              deltaMinor:
                anyOf:
                  - type: integer
                  - type: "null"
              priceEffectMinor:
                anyOf:
                  - type: integer
                  - type: "null"
              volumeEffectMinor:
                anyOf:
                  - type: integer
                  - type: "null"
              unknownInputs:
                type: array
                items:
                  type: string
                  enum:
                    - actual.unitPriceMinor
                    - actual.units
                    - baseline.unitPriceMinor
                    - baseline.units
            required:
              - sku
              - actualEvidence
              - baselineEvidence
              - status
              - actualMinor
              - baselineMinor
              - deltaMinor
              - priceEffectMinor
              - volumeEffectMinor
              - unknownInputs
            additionalProperties: false
          minItems: 1
          maxItems: 100
      required:
        - scope
        - currency
        - period
        - baselineKind
        - requiresReview
        - rows
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S085 synthetic price and volume bridge

Call bridge(input) in scripts/bridge.cjs with bounded same-period synthetic unit prices, quantities, and evidence references.

Use actual-volume price and baseline-price volume effects. Keep unknown operands explicit and do not recommend financial actions.
