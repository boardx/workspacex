---
name: credit-analysis
version: 0.1.0
capability_id: WX-WORK-S093
metadata:
  work:
    stableId: S093
    evalSuiteId: S093
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S093-credit-analysis.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
      - zh-CN
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        compatibility:
          type: string
          const: S093-synthetic-debt-coverage-v1
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: debt-service-coverage
        overlay:
          type: string
          enum:
            - en-US
            - zh-CN
        basis:
          type: object
          properties:
            currency:
              type: string
              enum:
                - USD
                - CNY
            month:
              type: string
              pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
          required:
            - currency
            - month
          additionalProperties: false
        cashAvailable:
          anyOf:
            - type: object
              properties:
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                month:
                  type: string
                  pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
                amountMinor:
                  type: integer
                  maximum: 1000000000000
                  minimum: -1000000000000
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,100}$
              required:
                - currency
                - month
                - amountMinor
                - sourceRef
              additionalProperties: false
            - type: "null"
        principalDue:
          anyOf:
            - type: object
              properties:
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                month:
                  type: string
                  pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
                amountMinor:
                  type: integer
                  maximum: 1000000000000
                  minimum: 0
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,100}$
              required:
                - currency
                - month
                - amountMinor
                - sourceRef
              additionalProperties: false
            - type: "null"
        interestDue:
          anyOf:
            - type: object
              properties:
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                month:
                  type: string
                  pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
                amountMinor:
                  type: integer
                  maximum: 1000000000000
                  minimum: 0
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,100}$
              required:
                - currency
                - month
                - amountMinor
                - sourceRef
              additionalProperties: false
            - type: "null"
      required:
        - compatibility
        - syntheticOnly
        - mode
        - overlay
        - basis
        - cashAvailable
        - principalDue
        - interestDue
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            status:
              type: string
              const: draft-review-required
            basis:
              type: object
              properties:
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                month:
                  type: string
                  pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
              required:
                - currency
                - month
              additionalProperties: false
            inputs:
              type: object
              properties:
                cashAvailable:
                  anyOf:
                    - type: object
                      properties:
                        currency:
                          type: string
                          enum:
                            - USD
                            - CNY
                        month:
                          type: string
                          pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
                        amountMinor:
                          type: integer
                          maximum: 1000000000000
                          minimum: -1000000000000
                        sourceRef:
                          type: string
                          pattern: ^[A-Za-z0-9_-]{1,100}$
                      required:
                        - currency
                        - month
                        - amountMinor
                        - sourceRef
                      additionalProperties: false
                    - type: "null"
                principalDue:
                  anyOf:
                    - type: object
                      properties:
                        currency:
                          type: string
                          enum:
                            - USD
                            - CNY
                        month:
                          type: string
                          pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
                        amountMinor:
                          type: integer
                          maximum: 1000000000000
                          minimum: 0
                        sourceRef:
                          type: string
                          pattern: ^[A-Za-z0-9_-]{1,100}$
                      required:
                        - currency
                        - month
                        - amountMinor
                        - sourceRef
                      additionalProperties: false
                    - type: "null"
                interestDue:
                  anyOf:
                    - type: object
                      properties:
                        currency:
                          type: string
                          enum:
                            - USD
                            - CNY
                        month:
                          type: string
                          pattern: ^20[0-9]{2}-(0[1-9]|1[0-2])$
                        amountMinor:
                          type: integer
                          maximum: 1000000000000
                          minimum: 0
                        sourceRef:
                          type: string
                          pattern: ^[A-Za-z0-9_-]{1,100}$
                      required:
                        - currency
                        - month
                        - amountMinor
                        - sourceRef
                      additionalProperties: false
                    - type: "null"
              required:
                - cashAvailable
                - principalDue
                - interestDue
              additionalProperties: false
            debtServiceMinor:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 2000000000000
                - type: "null"
            coverage:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: computed
                    ratio:
                      type: number
                    formula:
                      type: string
                      const: cash-available/debt-service
                  required:
                    - state
                    - ratio
                    - formula
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      const: not-computable
                    reason:
                      type: string
                      enum:
                        - evidence-incomplete
                        - zero-debt-service
                  required:
                    - state
                    - reason
                  additionalProperties: false
            issues:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                    enum:
                      - cashAvailable
                      - principalDue
                      - interestDue
                  reason:
                    type: string
                    enum:
                      - missing
                      - basis-mismatch
                required:
                  - field
                  - reason
                additionalProperties: false
              maxItems: 3
            reviewFlag:
              type: string
              enum:
                - negative-cash-available
                - possible-cash-shortfall
                - insufficient-evidence
                - zero-debt-service
                - none
          required:
            - ok
            - status
            - basis
            - inputs
            - debtServiceMinor
            - coverage
            - issues
            - reviewFlag
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              const: S093_INPUT_INVALID
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S093 synthetic debt-service coverage worksheet

Call coverage(input) in scripts/coverage.cjs with synthetic, same-period minor-unit cash-available, principal-due and interest-due evidence.

Report missing or mismatched evidence and distinguish zero debt service from unknown amounts.

Draft for human review. This worksheet does not make or recommend a lending decision.
