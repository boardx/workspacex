---
name: board-finance-pack
version: 0.2.0
capability_id: WX-WORK-S091
metadata:
  work:
    stableId: S091
    evalSuiteId: S091
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S091-board-finance-pack.md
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
        month:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        currency:
          type: string
          enum:
            - CNY
            - USD
        syntheticOnly:
          type: boolean
          const: true
        sections:
          type: object
          properties:
            operating:
              anyOf:
                - type: object
                  properties:
                    receipt:
                      type: object
                      properties:
                        month:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])$
                        currency:
                          type: string
                          enum:
                            - CNY
                            - USD
                        trialRunId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        stableId:
                          type: string
                          const: S079
                      required:
                        - month
                        - currency
                        - trialRunId
                        - versionId
                        - sha256
                        - stableId
                      additionalProperties: false
                    resultMinorUnits:
                      anyOf:
                        - type: string
                          pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                        - type: "null"
                  required:
                    - receipt
                    - resultMinorUnits
                  additionalProperties: false
                - type: "null"
            variance:
              anyOf:
                - type: object
                  properties:
                    receipt:
                      type: object
                      properties:
                        month:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])$
                        currency:
                          type: string
                          enum:
                            - CNY
                            - USD
                        trialRunId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        stableId:
                          type: string
                          const: S085
                      required:
                        - month
                        - currency
                        - trialRunId
                        - versionId
                        - sha256
                        - stableId
                      additionalProperties: false
                    deltaMinorUnits:
                      anyOf:
                        - type: string
                          pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                        - type: "null"
                  required:
                    - receipt
                    - deltaMinorUnits
                  additionalProperties: false
                - type: "null"
            liquidity:
              anyOf:
                - type: object
                  properties:
                    receipt:
                      type: object
                      properties:
                        month:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])$
                        currency:
                          type: string
                          enum:
                            - CNY
                            - USD
                        trialRunId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        stableId:
                          type: string
                          const: S081
                      required:
                        - month
                        - currency
                        - trialRunId
                        - versionId
                        - sha256
                        - stableId
                      additionalProperties: false
                    minimumBalanceMinorUnits:
                      anyOf:
                        - type: string
                          pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                        - type: "null"
                  required:
                    - receipt
                    - minimumBalanceMinorUnits
                  additionalProperties: false
                - type: "null"
          required:
            - operating
            - variance
            - liquidity
          additionalProperties: false
        projectId:
          type: string
          minLength: 1
          maxLength: 100
      required:
        - month
        - currency
        - syntheticOnly
        - sections
        - projectId
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        month:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        currency:
          type: string
          enum:
            - CNY
            - USD
        scope:
          type: string
          const: synthetic-board-finance-readiness
        sections:
          type: object
          properties:
            operating:
              type: object
              properties:
                status:
                  type: string
                  enum:
                    - missing-source
                    - unknown-result
                    - needs-follow-up
                    - available-for-review
                observedMinorUnits:
                  anyOf:
                    - type: string
                      pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                    - type: "null"
                receipt:
                  anyOf:
                    - type: object
                      properties:
                        month:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])$
                        currency:
                          type: string
                          enum:
                            - CNY
                            - USD
                        trialRunId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        stableId:
                          type: string
                          const: S079
                      required:
                        - month
                        - currency
                        - trialRunId
                        - versionId
                        - sha256
                        - stableId
                      additionalProperties: false
                    - type: "null"
              required:
                - status
                - observedMinorUnits
                - receipt
              additionalProperties: false
            variance:
              type: object
              properties:
                status:
                  type: string
                  enum:
                    - missing-source
                    - unknown-result
                    - needs-follow-up
                    - available-for-review
                observedMinorUnits:
                  anyOf:
                    - type: string
                      pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                    - type: "null"
                receipt:
                  anyOf:
                    - type: object
                      properties:
                        month:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])$
                        currency:
                          type: string
                          enum:
                            - CNY
                            - USD
                        trialRunId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        stableId:
                          type: string
                          const: S085
                      required:
                        - month
                        - currency
                        - trialRunId
                        - versionId
                        - sha256
                        - stableId
                      additionalProperties: false
                    - type: "null"
              required:
                - status
                - observedMinorUnits
                - receipt
              additionalProperties: false
            liquidity:
              type: object
              properties:
                status:
                  type: string
                  enum:
                    - missing-source
                    - unknown-result
                    - needs-follow-up
                    - available-for-review
                observedMinorUnits:
                  anyOf:
                    - type: string
                      pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                    - type: "null"
                receipt:
                  anyOf:
                    - type: object
                      properties:
                        month:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])$
                        currency:
                          type: string
                          enum:
                            - CNY
                            - USD
                        trialRunId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        stableId:
                          type: string
                          const: S081
                      required:
                        - month
                        - currency
                        - trialRunId
                        - versionId
                        - sha256
                        - stableId
                      additionalProperties: false
                    - type: "null"
              required:
                - status
                - observedMinorUnits
                - receipt
              additionalProperties: false
          required:
            - operating
            - variance
            - liquidity
          additionalProperties: false
        requiresHumanReview:
          type: boolean
          const: true
        validation:
          type: string
          enum:
            - available-for-review
            - needs-follow-up
        projectId:
          type: string
          minLength: 1
          maxLength: 100
      required:
        - month
        - currency
        - scope
        - sections
        - requiresHumanReview
        - validation
        - projectId
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S091 synthetic board-finance readiness

The worker resolves actor-owned current operating, variance, and liquidity trial artifacts before calling scripts/readiness.cjs.

Keep exact Skill references, missing evidence and the human review requirement.
