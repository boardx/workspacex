---
name: treasury-planning
version: 0.1.0
capability_id: WX-WORK-S092
metadata:
  work:
    stableId: S092
    evalSuiteId: S092
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S092-treasury-planning.md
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
        periods:
          type: array
          items:
            type: object
            properties:
              month:
                type: string
                pattern: ^\d{4}-(0[1-9]|1[0-2])$
              unrestrictedCash:
                type: object
                properties:
                  minorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - minorUnits
                  - evidenceId
                additionalProperties: false
              restrictedCash:
                type: object
                properties:
                  minorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - minorUnits
                  - evidenceId
                additionalProperties: false
              reserveTarget:
                type: object
                properties:
                  minorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - minorUnits
                  - evidenceId
                additionalProperties: false
              facility:
                type: object
                properties:
                  minorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  access:
                    type: string
                    enum:
                      - available
                      - unavailable
                      - unknown
                required:
                  - minorUnits
                  - evidenceId
                  - access
                additionalProperties: false
            required:
              - month
              - unrestrictedCash
              - restrictedCash
              - reserveTarget
              - facility
            additionalProperties: false
          minItems: 1
          maxItems: 12
      required:
        - syntheticOnly
        - currency
        - periods
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-reserve-coverage-draft
        currency:
          type: string
          enum:
            - CNY
            - USD
        periods:
          type: array
          items:
            type: object
            properties:
              evidence:
                type: object
                properties:
                  month:
                    type: string
                    pattern: ^\d{4}-(0[1-9]|1[0-2])$
                  unrestrictedCash:
                    type: object
                    properties:
                      minorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - minorUnits
                      - evidenceId
                    additionalProperties: false
                  restrictedCash:
                    type: object
                    properties:
                      minorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - minorUnits
                      - evidenceId
                    additionalProperties: false
                  reserveTarget:
                    type: object
                    properties:
                      minorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - minorUnits
                      - evidenceId
                    additionalProperties: false
                  facility:
                    type: object
                    properties:
                      minorUnits:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|[1-9][0-9]{0,17})$
                          - type: "null"
                      evidenceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      access:
                        type: string
                        enum:
                          - available
                          - unavailable
                          - unknown
                    required:
                      - minorUnits
                      - evidenceId
                      - access
                    additionalProperties: false
                required:
                  - month
                  - unrestrictedCash
                  - restrictedCash
                  - reserveTarget
                  - facility
                additionalProperties: false
              cashOnly:
                type: object
                properties:
                  status:
                    type: string
                    enum:
                      - covered
                      - shortfall
                      - unverifiable
                  headroomMinorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|-?[1-9][0-9]{0,18})$
                      - type: "null"
                required:
                  - status
                  - headroomMinorUnits
                additionalProperties: false
              knownAvailableFacilityMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|[1-9][0-9]{0,17})$
                  - type: "null"
              cashPlusFacility:
                type: object
                properties:
                  status:
                    type: string
                    enum:
                      - covered
                      - shortfall
                      - unverifiable
                  headroomMinorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|-?[1-9][0-9]{0,18})$
                      - type: "null"
                required:
                  - status
                  - headroomMinorUnits
                additionalProperties: false
            required:
              - evidence
              - cashOnly
              - knownAvailableFacilityMinorUnits
              - cashPlusFacility
            additionalProperties: false
          minItems: 1
          maxItems: 12
        requiresHumanReview:
          type: boolean
          const: true
      required:
        - scope
        - currency
        - periods
        - requiresHumanReview
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S092 synthetic reserve coverage

Call reserve(input) in scripts/reserve.cjs with bounded synthetic monthly reserve observations in one currency.

Distinguish cash-only coverage from hypothetical available-facility coverage. Preserve source labels and unknown resources.
