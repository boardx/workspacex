---
name: journal-entry
version: 0.2.0
capability_id: WX-WORK-S082
metadata:
  work:
    stableId: S082
    evalSuiteId: S082
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S082-journal-entry.md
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
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        currency:
          type: string
          enum:
            - CNY
            - USD
        lines:
          type: array
          items:
            type: object
            properties:
              lineId:
                type: string
                minLength: 1
                maxLength: 100
              accountCode:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              side:
                type: string
                enum:
                  - debit
                  - credit
              amountMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|[1-9][0-9]{0,17})$
                  - type: "null"
              evidenceId:
                type: string
                minLength: 1
                maxLength: 100
            required:
              - lineId
              - accountCode
              - side
              - amountMinorUnits
              - evidenceId
            additionalProperties: false
          minItems: 2
          maxItems: 100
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
        - period
        - currency
        - lines
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-journal-draft
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        currency:
          type: string
          enum:
            - CNY
            - USD
        lines:
          type: array
          items:
            type: object
            properties:
              lineId:
                type: string
                minLength: 1
                maxLength: 100
              accountCode:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              side:
                type: string
                enum:
                  - debit
                  - credit
              amountMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|[1-9][0-9]{0,17})$
                  - type: "null"
              evidenceId:
                type: string
                minLength: 1
                maxLength: 100
            required:
              - lineId
              - accountCode
              - side
              - amountMinorUnits
              - evidenceId
            additionalProperties: false
          minItems: 2
          maxItems: 100
        status:
          type: string
          enum:
            - balanced-draft
            - unbalanced
            - incomplete
            - no-positive-activity
        knownDebitMinorUnits:
          type: string
          pattern: ^(?:0|[1-9][0-9]{0,21})$
        knownCreditMinorUnits:
          type: string
          pattern: ^(?:0|[1-9][0-9]{0,21})$
        deltaMinorUnits:
          anyOf:
            - type: string
              pattern: ^(?:0|-?[1-9][0-9]{0,21})$
            - type: "null"
        missing:
          type: array
          items:
            type: object
            properties:
              lineId:
                type: string
                minLength: 1
                maxLength: 100
              fields:
                type: array
                items:
                  type: string
                  enum:
                    - accountCode
                    - amountMinorUnits
                minItems: 1
                maxItems: 2
            required:
              - lineId
              - fields
            additionalProperties: false
        requiresHumanReview:
          type: boolean
          const: true
        posted:
          type: boolean
          const: false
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
        - period
        - currency
        - lines
        - status
        - knownDebitMinorUnits
        - knownCreditMinorUnits
        - deltaMinorUnits
        - missing
        - requiresHumanReview
        - posted
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S082 non-posting journal draft

The worker supplies an exact authorized current project upload to scripts/draft.cjs.

Retain line evidence, separate known subtotals and unresolved fields, and report the exact debit-credit difference when it can be computed.
