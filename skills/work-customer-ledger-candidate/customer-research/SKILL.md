---
name: customer-research
version: 2.0.0
capability_id: WX-WORK-S009
metadata:
  work:
    stableId: S009
    evalSuiteId: S009
    domain: Shared / Universal
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S009-customer-research.md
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
          const: offline-customer-evidence-ledger
        observations:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              account:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              origin:
                type: string
                enum:
                  - direct
                  - relayed
                  - simulated
              consent:
                type: string
                enum:
                  - approved-fixture
                  - withheld
                  - unknown
            required:
              - id
              - account
              - evidenceRef
              - origin
              - consent
            additionalProperties: false
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        customers:
          type: array
          items:
            type: object
            properties:
              account:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              directRefs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                minItems: 1
                maxItems: 32
            required:
              - account
              - directRefs
            additionalProperties: false
          maxItems: 32
        exclusions:
          type: object
          properties:
            consentUnavailable:
              type: integer
              minimum: 0
              maximum: 32
            nonDirect:
              type: integer
              minimum: 0
              maximum: 32
            missingEvidence:
              type: integer
              minimum: 0
              maximum: 32
          required:
            - consentUnavailable
            - nonDirect
            - missingEvidence
          additionalProperties: false
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - customers
        - exclusions
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S009 offline customer evidence ledger

Call collect(input) in scripts/collect.cjs with synthetic source and consent annotations.

Group qualifying direct references by account and report excluded totals without details.
