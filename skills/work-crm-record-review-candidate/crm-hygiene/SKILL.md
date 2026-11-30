---
name: crm-hygiene
version: 2.0.0
capability_id: WX-WORK-S034
metadata:
  work:
    stableId: S034
    evalSuiteId: S034
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S034-crm-hygiene.md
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
          const: offline-crm-record-review
        asOfDay:
          type: integer
          minimum: 0
          maximum: 3650
        rows:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              organizationKey:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              opportunityKey:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              stage:
                type: string
                enum:
                  - open
                  - won
                  - lost
              amountMinor:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000000
                  - type: "null"
              expectedCloseDay:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 3650
                  - type: "null"
            required:
              - id
              - organizationKey
              - opportunityKey
              - stage
              - amountMinor
              - expectedCloseDay
            additionalProperties: false
          minItems: 1
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - asOfDay
        - rows
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        rows:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              issues:
                type: array
                items:
                  type: string
                  enum:
                    - duplicate-key
                    - missing-open-amount
                    - missing-close-day
                    - past-due
                maxItems: 4
              state:
                type: string
                enum:
                  - usable
                  - usable-with-caveats
                  - quarantine
            required:
              - id
              - issues
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 40
        duplicateGroups:
          type: array
          items:
            type: array
            items:
              type: string
              pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
            minItems: 2
            maxItems: 40
          maxItems: 20
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - rows
        - duplicateGroups
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S034 offline CRM record review

Call review(input) in scripts/review.cjs to check a synthetic opportunity snapshot.

Report open-field gaps and quarantine duplicate keys without proposing account mutations.
