---
name: data-validation
version: 3.0.0
capability_id: WX-WORK-S158
metadata:
  work:
    stableId: S158
    evalSuiteId: S158
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S158-data-validation.md
        commit: cc982b5d4edec83a0e8209a6eda9fd1a874eff5c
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
        profile:
          type: string
          const: finance-ledger
        scope:
          type: string
          const: pbc-ledger-reconciliation
        currency:
          type: string
          enum:
            - CNY
            - USD
        period:
          type: string
          pattern: ^\d{4}-(?:0[1-9]|1[0-2])$
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            pbc:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            ledger:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - pbc
            - ledger
          additionalProperties: false
        pbc:
          type: array
          items:
            type: object
            properties:
              key:
                type: array
                minItems: 2
                maxItems: 2
                items:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: string
                    minLength: 1
                    maxLength: 80
              amountMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9]\d{0,17})$
                  - type: "null"
            required:
              - key
              - amountMinorUnits
            additionalProperties: false
          minItems: 1
          maxItems: 5000
        ledger:
          type: array
          items:
            type: object
            properties:
              key:
                type: array
                minItems: 2
                maxItems: 2
                items:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: string
                    minLength: 1
                    maxLength: 80
              amountMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9]\d{0,17})$
                  - type: "null"
            required:
              - key
              - amountMinorUnits
            additionalProperties: false
          minItems: 1
          maxItems: 5000
      required:
        - profile
        - scope
        - currency
        - period
        - sources
        - pbc
        - ledger
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        profile:
          type: string
          const: finance-ledger
        scope:
          type: string
          const: pbc-ledger-reconciliation
        currency:
          type: string
          enum:
            - CNY
            - USD
        period:
          type: string
          pattern: ^\d{4}-(?:0[1-9]|1[0-2])$
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            pbc:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            ledger:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - pbc
            - ledger
          additionalProperties: false
        status:
          type: string
          const: pending-review
        gate:
          type: string
          const: block
        uncoveredRuleFamilies:
          type: array
          minItems: 4
          maxItems: 4
          items:
            - type: string
              const: double-entry
            - type: string
              const: account-mapping
            - type: string
              const: closed-period-integrity
            - type: string
              const: exchange-rate
        reconciliationStatus:
          type: string
          enum:
            - pass
            - fail
            - unverifiable
        snapshots:
          type: object
          properties:
            pbc:
              type: integer
              exclusiveMinimum: 0
            ledger:
              type: integer
              exclusiveMinimum: 0
          required:
            - pbc
            - ledger
          additionalProperties: false
        counts:
          type: array
          items:
            type: object
            properties:
              reason:
                type: string
                enum:
                  - missing-pbc
                  - missing-ledger
                  - amount-mismatch
                  - missing-amount
                  - duplicate-key
              count:
                type: integer
                minimum: 0
            required:
              - reason
              - count
            additionalProperties: false
          minItems: 5
          maxItems: 5
        samples:
          type: array
          items:
            type: object
            properties:
              key:
                type: array
                minItems: 2
                maxItems: 2
                items:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: string
                    minLength: 1
                    maxLength: 80
              reason:
                type: string
                enum:
                  - missing-pbc
                  - missing-ledger
                  - amount-mismatch
                  - missing-amount
                  - duplicate-key
              pbcMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9]\d{0,17})$
                  - type: "null"
              ledgerMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|-?[1-9]\d{0,17})$
                  - type: "null"
            required:
              - key
              - reason
              - pbcMinorUnits
              - ledgerMinorUnits
            additionalProperties: false
          maxItems: 50
        bridge:
          anyOf:
            - type: object
              properties:
                pbcTotal:
                  type: string
                  pattern: ^(?:0|-?[1-9]\d{0,23})$
                pbcOnly:
                  type: string
                  pattern: ^(?:0|-?[1-9]\d{0,23})$
                ledgerOnly:
                  type: string
                  pattern: ^(?:0|-?[1-9]\d{0,23})$
                pairedDifference:
                  type: string
                  pattern: ^(?:0|-?[1-9]\d{0,23})$
                bridgedLedger:
                  type: string
                  pattern: ^(?:0|-?[1-9]\d{0,23})$
                ledgerTotal:
                  type: string
                  pattern: ^(?:0|-?[1-9]\d{0,23})$
              required:
                - pbcTotal
                - pbcOnly
                - ledgerOnly
                - pairedDifference
                - bridgedLedger
                - ledgerTotal
              additionalProperties: false
            - type: "null"
      required:
        - profile
        - scope
        - currency
        - period
        - sources
        - status
        - gate
        - uncoveredRuleFamilies
        - reconciliationStatus
        - snapshots
        - counts
        - samples
        - bridge
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S158 synthetic finance-ledger reconciliation candidate

Call reconcile(input) in scripts/reconcile.cjs with server-bound PBC and ledger snapshots.

Compare declared composite keys in the same period and currency. Use base-10 integer minor units with zero tolerance.

Keep duplicate keys and missing amounts unverifiable. List exact exceptions, snapshot counts and an arithmetic bridge when possible.

Hold the downstream gate while required finance rule families are unverified. Do not write to either source.
