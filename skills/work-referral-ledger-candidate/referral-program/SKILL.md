---
name: referral-program
version: 0.1.0
capability_id: WX-WORK-S060
metadata:
  work:
    stableId: S060
    evalSuiteId: S060
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S060-referral-program.md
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
        scope:
          type: string
          const: offline-referral-ledger
        events:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              referralCode:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              conversion:
                type: boolean
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - referralCode
              - conversion
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 48
      required:
        - syntheticOnly
        - scope
        - events
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        events:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              status:
                type: string
                enum:
                  - attributed
                  - not-converted
                  - missing-evidence
                  - conflicting-record
              referralCode:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - status
              - referralCode
            additionalProperties: false
          minItems: 1
          maxItems: 48
        repeatedEventIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 48
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - events
        - repeatedEventIds
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S060 offline referral attribution ledger

Call reconcile(input) in scripts/reconcile.cjs with bounded synthetic referral observations.

Report repeated and conflicting events without granting rewards.
