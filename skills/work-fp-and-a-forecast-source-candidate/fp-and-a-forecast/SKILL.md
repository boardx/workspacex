---
name: fp-and-a-forecast
version: 0.2.0
capability_id: WX-WORK-S079
metadata:
  work:
    stableId: S079
    evalSuiteId: S079
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S079-fp-and-a-forecast.md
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
        drivers:
          type: array
          items:
            type: object
            properties:
              month:
                type: string
                pattern: ^\d{4}-(0[1-9]|1[0-2])$
              scenario:
                type: string
                enum:
                  - base
                  - downside
              unitVolume:
                type: object
                properties:
                  value:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,8})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - value
                  - evidenceId
                additionalProperties: false
              unitPrice:
                type: object
                properties:
                  value:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - value
                  - evidenceId
                additionalProperties: false
              variableCostPerUnit:
                type: object
                properties:
                  value:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - value
                  - evidenceId
                additionalProperties: false
              fixedCost:
                type: object
                properties:
                  value:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - value
                  - evidenceId
                additionalProperties: false
            required:
              - month
              - scenario
              - unitVolume
              - unitPrice
              - variableCostPerUnit
              - fixedCost
            additionalProperties: false
          minItems: 1
          maxItems: 24
        source:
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
            projectId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - versionId
            - sha256
            - artifactId
            - projectId
          additionalProperties: false
      required:
        - syntheticOnly
        - currency
        - drivers
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-operating-forecast
        currency:
          type: string
          enum:
            - CNY
            - USD
        rows:
          type: array
          items:
            type: object
            properties:
              drivers:
                type: object
                properties:
                  month:
                    type: string
                    pattern: ^\d{4}-(0[1-9]|1[0-2])$
                  scenario:
                    type: string
                    enum:
                      - base
                      - downside
                  unitVolume:
                    type: object
                    properties:
                      value:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,8})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - value
                      - evidenceId
                    additionalProperties: false
                  unitPrice:
                    type: object
                    properties:
                      value:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - value
                      - evidenceId
                    additionalProperties: false
                  variableCostPerUnit:
                    type: object
                    properties:
                      value:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - value
                      - evidenceId
                    additionalProperties: false
                  fixedCost:
                    type: object
                    properties:
                      value:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - value
                      - evidenceId
                    additionalProperties: false
                required:
                  - month
                  - scenario
                  - unitVolume
                  - unitPrice
                  - variableCostPerUnit
                  - fixedCost
                additionalProperties: false
              revenueMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                  - type: "null"
              totalVariableCostMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                  - type: "null"
              operatingResultMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9][0-9]{0,27})$
                  - type: "null"
              status:
                type: string
                enum:
                  - profit
                  - loss
                  - break-even
                  - unverifiable
              missingDrivers:
                type: array
                items:
                  type: string
                  enum:
                    - unitVolume
                    - unitPrice
                    - variableCostPerUnit
                    - fixedCost
                maxItems: 4
            required:
              - drivers
              - revenueMinorUnits
              - totalVariableCostMinorUnits
              - operatingResultMinorUnits
              - status
              - missingDrivers
            additionalProperties: false
          minItems: 1
          maxItems: 24
        requiresHumanReview:
          type: boolean
          const: true
        source:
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
            projectId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - versionId
            - sha256
            - artifactId
            - projectId
          additionalProperties: false
      required:
        - scope
        - currency
        - rows
        - requiresHumanReview
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S079 driver-based operating forecast

The trial worker passes the exact authorized operating drivers file to scripts/forecast.cjs.

Preserve evidence per driver and leave revenue, variable cost or operating result unknown whenever a required input is missing.
