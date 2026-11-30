---
name: data-storytelling
version: 0.1.0
capability_id: WX-WORK-S172
metadata:
  work:
    stableId: S172
    evalSuiteId: S172
    domain: Data
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S172-data-storytelling.md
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
          const: ad-hoc
        audience:
          type: object
          properties:
            level:
              type: string
              enum:
                - exec
                - manager
                - practitioner
            numeracy:
              type: string
              enum:
                - low
                - high
            timeBudget:
              type: string
              enum:
                - 60s
                - 5min
                - deep
          required:
            - level
            - numeracy
            - timeBudget
          additionalProperties: false
        question:
          type: string
          minLength: 1
          maxLength: 500
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        format:
          type: string
          const: narrative-md
        inlineResults:
          type: array
          items:
            type: object
            properties:
              resultId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              source:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              value:
                anyOf:
                  - type: string
                    pattern: ^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$
                    maxLength: 32
                  - type: "null"
              unit:
                type: string
                enum:
                  - count
                  - percent
                  - USD
                  - CNY
                  - hours
              denominator:
                type: string
                pattern: ^[1-9][0-9]{0,17}$
            required:
              - resultId
              - source
              - value
              - unit
            additionalProperties: false
          minItems: 1
          maxItems: 20
      required:
        - syntheticOnly
        - mode
        - audience
        - question
        - locale
        - format
        - inlineResults
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-unverified-observation-draft
        mode:
          type: string
          const: ad-hoc
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        governingMessage:
          type: object
          properties:
            text:
              type: string
            messageKind:
              type: string
              const: no-conclusion
            assertionStrength:
              type: string
              const: hypothesis
          required:
            - text
            - messageKind
            - assertionStrength
          additionalProperties: false
        beats:
          type: array
          items:
            type: object
            properties:
              anchor:
                type: object
                properties:
                  kind:
                    type: string
                    const: inline
                  id:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  source:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                required:
                  - kind
                  - id
                  - source
                additionalProperties: false
              body:
                type: string
              sourceValue:
                type: string
                pattern: ^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$
                maxLength: 32
              unit:
                type: string
                enum:
                  - count
                  - percent
                  - USD
                  - CNY
                  - hours
              denominator:
                type: string
                pattern: ^[1-9][0-9]{0,17}$
              assertionStrength:
                type: string
                const: preliminary
              causalLanguage:
                type: boolean
                const: false
            required:
              - anchor
              - body
              - sourceValue
              - unit
              - assertionStrength
              - causalLanguage
            additionalProperties: false
          maxItems: 5
        omissions:
          type: array
          items:
            type: object
            properties:
              resultId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              reason:
                type: string
                enum:
                  - unknown-value
                  - missing-denominator
                  - time-budget
            required:
              - resultId
              - reason
            additionalProperties: false
          maxItems: 20
        claimsLedger:
          type: array
          items:
            type: object
            properties:
              beatIndex:
                type: integer
                minimum: 1
                maximum: 5
              anchorRef:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              assertionStrength:
                type: string
                const: preliminary
            required:
              - beatIndex
              - anchorRef
              - assertionStrength
            additionalProperties: false
          maxItems: 5
        rendered:
          type: string
        requiresHumanReview:
          type: boolean
          const: true
      required:
        - scope
        - mode
        - locale
        - governingMessage
        - beats
        - omissions
        - claimsLedger
        - rendered
        - requiresHumanReview
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S172 internal synthetic observation draft

Call draft(input) in scripts/story.cjs for a bounded synthetic ad-hoc observation list.

Retain observation anchors and omissions. Use only preliminary observations and a no-conclusion governing message.
