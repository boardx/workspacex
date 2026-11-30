---
name: cash-flow-forecast
version: 0.2.0
capability_id: WX-WORK-S081
metadata:
  work:
    stableId: S081
    evalSuiteId: S081
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S081-cash-flow-forecast.md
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
        startDate:
          type: string
          pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
        endDate:
          type: string
          pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
        opening:
          type: object
          properties:
            amountMinorUnits:
              anyOf:
                - type: string
                  pattern: ^(?:0|-?[1-9][0-9]{0,17})$
                - type: "null"
            evidenceId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - amountMinorUnits
            - evidenceId
          additionalProperties: false
        scenarios:
          type: object
          properties:
            base:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                    minLength: 1
                    maxLength: 100
                  date:
                    type: string
                    pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                  netMinorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|-?[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - id
                  - date
                  - netMinorUnits
                  - evidenceId
                additionalProperties: false
              maxItems: 100
            downside:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                    minLength: 1
                    maxLength: 100
                  date:
                    type: string
                    pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                  netMinorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|-?[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - id
                  - date
                  - netMinorUnits
                  - evidenceId
                additionalProperties: false
              maxItems: 100
          required:
            - base
            - downside
          additionalProperties: false
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            opening:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            base:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            downside:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - opening
            - base
            - downside
          additionalProperties: false
      required:
        - syntheticOnly
        - currency
        - startDate
        - endDate
        - opening
        - scenarios
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-dated-cash-flow
        currency:
          type: string
          enum:
            - CNY
            - USD
        startDate:
          type: string
          pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
        endDate:
          type: string
          pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
        opening:
          type: object
          properties:
            amountMinorUnits:
              anyOf:
                - type: string
                  pattern: ^(?:0|-?[1-9][0-9]{0,17})$
                - type: "null"
            evidenceId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - amountMinorUnits
            - evidenceId
          additionalProperties: false
        scenarios:
          type: object
          properties:
            base:
              type: object
              properties:
                dates:
                  type: array
                  items:
                    type: object
                    properties:
                      date:
                        type: string
                        pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                      netMinorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|-?[1-9][0-9]{0,21})$
                          - type: "null"
                      closingBalanceMinorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|-?[1-9][0-9]{0,21})$
                          - type: "null"
                      movementEvidence:
                        type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 100
                      missingMovementIds:
                        type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 100
                    required:
                      - date
                      - netMinorUnits
                      - closingBalanceMinorUnits
                      - movementEvidence
                      - missingMovementIds
                    additionalProperties: false
                  minItems: 2
                  maxItems: 102
                firstKnownNegativeDate:
                  anyOf:
                    - type: string
                      pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                    - type: "null"
                complete:
                  type: boolean
              required:
                - dates
                - firstKnownNegativeDate
                - complete
              additionalProperties: false
            downside:
              type: object
              properties:
                dates:
                  type: array
                  items:
                    type: object
                    properties:
                      date:
                        type: string
                        pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                      netMinorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|-?[1-9][0-9]{0,21})$
                          - type: "null"
                      closingBalanceMinorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|-?[1-9][0-9]{0,21})$
                          - type: "null"
                      movementEvidence:
                        type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 100
                      missingMovementIds:
                        type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 100
                    required:
                      - date
                      - netMinorUnits
                      - closingBalanceMinorUnits
                      - movementEvidence
                      - missingMovementIds
                    additionalProperties: false
                  minItems: 2
                  maxItems: 102
                firstKnownNegativeDate:
                  anyOf:
                    - type: string
                      pattern: ^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                    - type: "null"
                complete:
                  type: boolean
              required:
                - dates
                - firstKnownNegativeDate
                - complete
              additionalProperties: false
          required:
            - base
            - downside
          additionalProperties: false
        requiresHumanDecision:
          type: boolean
          const: true
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            opening:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            base:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            downside:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - opening
            - base
            - downside
          additionalProperties: false
      required:
        - scope
        - currency
        - startDate
        - endDate
        - opening
        - scenarios
        - requiresHumanDecision
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S081 dated cash flow forecast

The worker passes exact authorized opening, base and downside project artifacts to scripts/forecast.cjs.

Retain movement evidence and unknown balances. Return an analysis draft for human review.
