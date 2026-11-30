---
name: market-sizing
version: 1.0.1
capability_id: WX-WORK-S167
metadata:
  work:
    stableId: S167
    evalSuiteId: S167
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S167-market-sizing.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: RefoundAI/lenny-skills
        path: skills/evaluating-startup-ideas/references/artifacts.md
        commit: 13598cc54e09399bc1bc1398b0fca284110efb2f
        license: MIT
        strategy: reference-only
        copied: false
      - repo: K-Dense-AI/claude-scientific-skills
        path: skills/market-research-reports/scripts/calculate_market_sizing.py
        commit: 49c6e97775eaa18ba791bebe23162a70ae601c18
        license: MIT
        strategy: reference-only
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
        marketKind:
          type: string
          const: product-or-service
        marketDefinition:
          type: object
          properties:
            buyer:
              type: string
              minLength: 1
              maxLength: 300
            offering:
              type: string
              minLength: 1
              maxLength: 300
            geography:
              type: string
              minLength: 1
              maxLength: 300
            currency:
              type: string
              enum:
                - CNY
                - USD
            baseYear:
              type: integer
              minimum: 2000
              maximum: 2100
            priceBasis:
              type: string
              const: nominal
            taxBasis:
              type: string
              enum:
                - incl-tax
                - excl-tax
            denominatorId:
              type: string
              pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
          required:
            - buyer
            - offering
            - geography
            - currency
            - baseYear
            - priceBasis
            - taxBasis
            - denominatorId
          additionalProperties: false
        topDown:
          type: array
          items:
            type: object
            properties:
              coverageKey:
                type: string
                pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
              evidence:
                type: object
                properties:
                  sourceId:
                    type: string
                    pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
                  versionId:
                    type: string
                    pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 300
                  asOfYear:
                    type: integer
                    minimum: 2000
                    maximum: 2100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                  - asOfYear
                additionalProperties: false
              basis:
                type: object
                properties:
                  currency:
                    type: string
                    enum:
                      - CNY
                      - USD
                  priceBasis:
                    type: string
                    const: nominal
                  taxBasis:
                    type: string
                    enum:
                      - incl-tax
                      - excl-tax
                  denominatorId:
                    type: string
                    pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
                required:
                  - currency
                  - priceBasis
                  - taxBasis
                  - denominatorId
                additionalProperties: false
              valueBasis:
                type: string
                enum:
                  - end-customer-spend
                  - vendor-revenue
                  - channel-revenue
                  - stock
              annualMinor:
                type: integer
                minimum: 0
                maximum: 1000000000000
            required:
              - coverageKey
              - evidence
              - basis
              - valueBasis
              - annualMinor
            additionalProperties: false
          minItems: 1
          maxItems: 30
        bottomUp:
          type: array
          items:
            type: object
            properties:
              coverageKey:
                type: string
                pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
              evidence:
                type: object
                properties:
                  sourceId:
                    type: string
                    pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
                  versionId:
                    type: string
                    pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 300
                  asOfYear:
                    type: integer
                    minimum: 2000
                    maximum: 2100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                  - asOfYear
                additionalProperties: false
              basis:
                type: object
                properties:
                  currency:
                    type: string
                    enum:
                      - CNY
                      - USD
                  priceBasis:
                    type: string
                    const: nominal
                  taxBasis:
                    type: string
                    enum:
                      - incl-tax
                      - excl-tax
                  denominatorId:
                    type: string
                    pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
                required:
                  - currency
                  - priceBasis
                  - taxBasis
                  - denominatorId
                additionalProperties: false
              accounts:
                type: integer
                minimum: 0
                maximum: 1000000
              addressableBps:
                type: integer
                minimum: 0
                maximum: 10000
              annualUnitsPerAccount:
                type: integer
                minimum: 0
                maximum: 10000
              priceMinorPerUnit:
                type: integer
                minimum: 0
                maximum: 1000000000000
            required:
              - coverageKey
              - evidence
              - basis
              - accounts
              - addressableBps
              - annualUnitsPerAccount
              - priceMinorPerUnit
            additionalProperties: false
          minItems: 1
          maxItems: 30
        tolerancePct:
          type: integer
          minimum: 5
          maximum: 50
        scopeDifferences:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 300
          maxItems: 10
        scenarios:
          type: array
          items:
            type: object
            properties:
              scenarioId:
                type: string
                pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
              serviceableBps:
                type: integer
                minimum: 0
                maximum: 10000
              attainableShareBps:
                type: integer
                minimum: 0
                maximum: 10000
              evidence:
                type: string
                minLength: 1
                maxLength: 300
              horizonYears:
                type: integer
                minimum: 1
                maximum: 10
              comparableMaxShareBps:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 10000
                  - type: "null"
              shareJustification:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 300
                  - type: "null"
            required:
              - scenarioId
              - serviceableBps
              - attainableShareBps
              - evidence
              - horizonYears
              - comparableMaxShareBps
              - shareJustification
            additionalProperties: false
          minItems: 2
          maxItems: 5
      required:
        - syntheticOnly
        - marketKind
        - marketDefinition
        - topDown
        - bottomUp
        - tolerancePct
        - scopeDifferences
        - scenarios
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        marketDefinition:
          type: object
          properties:
            buyer:
              type: string
              minLength: 1
              maxLength: 300
            offering:
              type: string
              minLength: 1
              maxLength: 300
            geography:
              type: string
              minLength: 1
              maxLength: 300
            currency:
              type: string
              enum:
                - CNY
                - USD
            baseYear:
              type: integer
              minimum: 2000
              maximum: 2100
            priceBasis:
              type: string
              const: nominal
            taxBasis:
              type: string
              enum:
                - incl-tax
                - excl-tax
            denominatorId:
              type: string
              pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
          required:
            - buyer
            - offering
            - geography
            - currency
            - baseYear
            - priceBasis
            - taxBasis
            - denominatorId
          additionalProperties: false
        verdict:
          type: string
          const: directional
        topDownTamMinor:
          type: string
          pattern: ^(0|[1-9]\d{0,26})$
        bottomUpTamMinor:
          type: string
          pattern: ^(0|[1-9]\d{0,26})$
        reconciliation:
          type: object
          properties:
            status:
              type: string
              enum:
                - reconciled
                - unreconciled
            gapBasisPoints:
              type: integer
              minimum: 0
              maximum: 20000
            tolerancePct:
              type: integer
              minimum: 5
              maximum: 50
            scopeDifferences:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 300
              maxItems: 10
          required:
            - status
            - gapBasisPoints
            - tolerancePct
            - scopeDifferences
          additionalProperties: false
        scenarios:
          type: array
          items:
            type: object
            properties:
              scenarioId:
                type: string
                pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
              samRangeMinor:
                type: array
                minItems: 2
                maxItems: 2
                items:
                  - type: string
                    pattern: ^(0|[1-9]\d{0,26})$
                  - type: string
                    pattern: ^(0|[1-9]\d{0,26})$
              somRangeMinor:
                anyOf:
                  - type: array
                    minItems: 2
                    maxItems: 2
                    items:
                      - type: string
                        pattern: ^(0|[1-9]\d{0,26})$
                      - type: string
                        pattern: ^(0|[1-9]\d{0,26})$
                  - type: "null"
              horizonYears:
                type: integer
                minimum: 1
                maximum: 10
              notARevenueForecast:
                type: boolean
                const: true
              shareStatus:
                type: string
                enum:
                  - declared-for-review
                  - unsupported-share
              constraintBasis:
                type: string
                minLength: 1
                maxLength: 300
            required:
              - scenarioId
              - samRangeMinor
              - somRangeMinor
              - horizonYears
              - notARevenueForecast
              - shareStatus
              - constraintBasis
            additionalProperties: false
          minItems: 2
          maxItems: 5
        sources:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
                pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
              versionId:
                type: string
                pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
              sha256:
                type: string
                pattern: ^[a-f0-9]{64}$
              anchor:
                type: string
                minLength: 1
                maxLength: 300
              asOfYear:
                type: integer
                minimum: 2000
                maximum: 2100
            required:
              - sourceId
              - versionId
              - sha256
              - anchor
              - asOfYear
            additionalProperties: false
          minItems: 2
          maxItems: 60
        staleSourceIds:
          type: array
          items:
            type: string
            pattern: ^[a-z0-9][a-z0-9_-]{0,79}$
          maxItems: 60
        calculatorInputSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        sourceAuthorityVerified:
          type: boolean
          const: false
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - marketDefinition
        - verdict
        - topDownTamMinor
        - bottomUpTamMinor
        - reconciliation
        - scenarios
        - sources
        - staleSourceIds
        - calculatorInputSha256
        - sourceAuthorityVerified
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S167 synthetic product or service sizing

Validate a bounded synthetic fixture and call calculateMarketSize(input) in scripts/calculate.cjs.

Keep two independent TAM estimates, report reconciliation and hold unsupported shares.

This directional draft does not establish source authority, recommend investment or predict revenue.
