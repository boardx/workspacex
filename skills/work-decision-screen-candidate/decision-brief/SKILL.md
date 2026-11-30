---
name: decision-brief
version: 2.0.0
capability_id: WX-WORK-S012
metadata:
  work:
    stableId: S012
    evalSuiteId: S012
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S012-decision-brief.md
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
        mode:
          type: string
          const: evidence-backed
        baselineOptionId:
          type: string
          minLength: 1
          maxLength: 80
        budget:
          type: object
          properties:
            constraintId:
              type: string
              minLength: 1
              maxLength: 80
            source:
              type: string
              const: input
            currency:
              type: string
              enum:
                - CNY
                - USD
            maxMinorUnits:
              type: integer
              minimum: 0
              maximum: 9007199254740991
          required:
            - constraintId
            - source
            - currency
            - maxMinorUnits
          additionalProperties: false
        options:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
                minLength: 1
                maxLength: 80
              estimate:
                anyOf:
                  - type: object
                    properties:
                      currency:
                        type: string
                        enum:
                          - CNY
                          - USD
                      minorUnits:
                        type: integer
                        minimum: 0
                        maximum: 9007199254740991
                      claimRef:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - currency
                      - minorUnits
                      - claimRef
                    additionalProperties: false
                  - type: "null"
            required:
              - optionId
              - estimate
            additionalProperties: false
          minItems: 2
          maxItems: 20
      required:
        - syntheticOnly
        - mode
        - baselineOptionId
        - budget
        - options
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: budget-screen-only
        status:
          type: string
          enum:
            - needs-framing
            - provisional-pending-risk
        budget:
          type: object
          properties:
            constraintId:
              type: string
              minLength: 1
              maxLength: 80
            source:
              type: string
              const: input
            currency:
              type: string
              enum:
                - CNY
                - USD
            maxMinorUnits:
              type: integer
              minimum: 0
              maximum: 9007199254740991
          required:
            - constraintId
            - source
            - currency
            - maxMinorUnits
          additionalProperties: false
        survivors:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
                minLength: 1
                maxLength: 80
              constraintSatisfied:
                type:
                  - boolean
                  - string
                enum:
                  - true
                  - unknown
              claimRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: "null"
            required:
              - optionId
              - constraintSatisfied
              - claimRef
            additionalProperties: false
        screenedOut:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
                minLength: 1
                maxLength: 80
              reason:
                type: string
                const: violates-constraint
              constraintId:
                type: string
                minLength: 1
                maxLength: 80
              claimRef:
                type: string
                minLength: 1
                maxLength: 80
              minorUnits:
                type: integer
                minimum: 0
                maximum: 9007199254740991
            required:
              - optionId
              - reason
              - constraintId
              - claimRef
              - minorUnits
            additionalProperties: false
        openQuestions:
          type: array
          items:
            type: string
        riskHandoff:
          type: object
          properties:
            pending:
              type: boolean
              const: true
          required:
            - pending
          additionalProperties: false
      required:
        - scope
        - status
        - budget
        - survivors
        - screenedOut
        - openQuestions
        - riskHandoff
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S012 synthetic budget screening candidate

Validate the synthetic input and call screen(input) in scripts/screen.cjs.

Exclude options above the supplied cap. Missing estimates and currency mismatches require clarification.

Claim references are synthetic fixture labels. Do not select an option, attest evidence, or mark risk assessed.
