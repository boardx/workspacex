---
name: month-end-close
version: 0.6.0
capability_id: WX-WORK-S084
metadata:
  work:
    stableId: S084
    evalSuiteId: S084
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S084-month-end-close.md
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
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        financeEvidence:
          type: object
          properties:
            receipt:
              type: object
              properties:
                trialRunId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
            reconciliationStatus:
              type: string
              enum:
                - pass
                - fail
                - unverifiable
            exceptionCount:
              type: integer
              minimum: 0
              maximum: 10000
            underlyingSources:
              type: object
              properties:
                pbc:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                ledger:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
              required:
                - pbc
                - ledger
              additionalProperties: false
          required:
            - receipt
            - reconciliationStatus
            - exceptionCount
            - underlyingSources
          additionalProperties: false
        bankEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: bank-reconciliation
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                accountId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                deltaMinor:
                  anyOf:
                    - type: string
                      pattern: ^(?:0|-?[1-9][0-9]{0,18})$
                    - type: "null"
                sourceRefs:
                  type: object
                  properties:
                    bank:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                        anchor:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - artifactId
                        - versionId
                        - sha256
                        - anchor
                      additionalProperties: false
                    ledger:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                        anchor:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - artifactId
                        - versionId
                        - sha256
                        - anchor
                      additionalProperties: false
                  required:
                    - bank
                    - ledger
                  additionalProperties: false
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - accountId
                - period
                - currency
                - state
                - deltaMinor
                - sourceRefs
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
        cutoffEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: cutoff-review
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                source:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                observedExceptionCount:
                  type: integer
                  minimum: 0
                  maximum: 200
                findings:
                  type: array
                  items:
                    type: object
                    properties:
                      entryId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      servicePeriod:
                        anyOf:
                          - type: string
                            pattern: ^\d{4}-(0[1-9]|1[0-2])$
                          - type: "null"
                      postingPeriod:
                        anyOf:
                          - type: string
                            pattern: ^\d{4}-(0[1-9]|1[0-2])$
                          - type: "null"
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                      status:
                        type: string
                        enum:
                          - unknown
                          - outside-period
                          - aligned
                          - cutoff-difference
                    required:
                      - entryId
                      - servicePeriod
                      - postingPeriod
                      - anchor
                      - status
                    additionalProperties: false
                  maxItems: 200
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - period
                - source
                - state
                - observedExceptionCount
                - findings
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
        subledgerEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: subledger-tie-out
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                controlGroup:
                  type: string
                  minLength: 1
                  maxLength: 100
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                observedDifferences:
                  type: integer
                  minimum: 0
                  maximum: 200
                sourceRefs:
                  type: object
                  properties:
                    subledger:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                      required:
                        - artifactId
                        - versionId
                        - sha256
                      additionalProperties: false
                    generalLedger:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                      required:
                        - artifactId
                        - versionId
                        - sha256
                      additionalProperties: false
                  required:
                    - subledger
                    - generalLedger
                  additionalProperties: false
                findings:
                  type: array
                  items:
                    type: object
                    properties:
                      accountRef:
                        type: string
                        minLength: 1
                        maxLength: 100
                      status:
                        type: string
                        enum:
                          - matched
                          - difference
                          - unknown
                          - missing-subledger
                          - missing-general-ledger
                      deltaMinor:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|-?[1-9][0-9]{0,18})$
                          - type: "null"
                      subledgerAnchor:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 100
                          - type: "null"
                      generalLedgerAnchor:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 100
                          - type: "null"
                    required:
                      - accountRef
                      - status
                      - deltaMinor
                      - subledgerAnchor
                      - generalLedgerAnchor
                    additionalProperties: false
                  maxItems: 400
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - period
                - controlGroup
                - currency
                - state
                - observedDifferences
                - sourceRefs
                - findings
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
        journalEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: journal-review
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                source:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                observedExceptions:
                  type: integer
                  minimum: 0
                  maximum: 200
                findings:
                  type: array
                  items:
                    type: object
                    properties:
                      entryId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      status:
                        type: string
                        enum:
                          - issue-open
                          - same-person
                          - review-unverified
                          - no-issue-recorded
                      journalAnchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                      reviewAnchor:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 100
                          - type: "null"
                    required:
                      - entryId
                      - status
                      - journalAnchor
                      - reviewAnchor
                    additionalProperties: false
                  maxItems: 200
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - period
                - source
                - state
                - observedExceptions
                - findings
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
      required:
        - period
        - projectId
        - financeEvidence
        - bankEvidence
        - cutoffEvidence
        - subledgerEvidence
        - journalEvidence
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        period:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        scope:
          type: string
          const: month-end-evidence-checklist
        validation:
          type: string
          enum:
            - ready-for-human-review
            - needs-evidence-or-resolution
        requiresHumanDecision:
          type: boolean
          const: true
        summary:
          type: string
          minLength: 1
          maxLength: 160
        checks:
          type: array
          items:
            type: object
            properties:
              check:
                type: string
                enum:
                  - bank-reconciliation
                  - subledger-tie-out
                  - cutoff-review
                  - journal-review
              state:
                type: string
                enum:
                  - evidence-ready
                  - missing
                  - stale
                  - unknown
                  - conflicting
                  - open-exceptions
              currentEvidenceIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
              staleEvidenceIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
              openExceptionCount:
                anyOf:
                  - type: integer
                    minimum: 0
                  - type: "null"
              proposedAction:
                type: string
                enum:
                  - review-evidence
                  - obtain-current-evidence
                  - clarify-open-count
                  - reconcile-conflicting-counts
                  - resolve-open-exceptions
            required:
              - check
              - state
              - currentEvidenceIds
              - staleEvidenceIds
              - openExceptionCount
              - proposedAction
            additionalProperties: false
          minItems: 4
          maxItems: 4
        riskFlags:
          type: array
          items:
            type: object
            properties:
              check:
                type: string
                enum:
                  - bank-reconciliation
                  - subledger-tie-out
                  - cutoff-review
                  - journal-review
              state:
                type: string
                enum:
                  - missing
                  - stale
                  - unknown
                  - conflicting
                  - open-exceptions
            required:
              - check
              - state
            additionalProperties: false
          maxItems: 4
        financeEvidence:
          type: object
          properties:
            receipt:
              type: object
              properties:
                trialRunId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
            reconciliationStatus:
              type: string
              enum:
                - pass
                - fail
                - unverifiable
            exceptionCount:
              type: integer
              minimum: 0
              maximum: 10000
            underlyingSources:
              type: object
              properties:
                pbc:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                ledger:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
              required:
                - pbc
                - ledger
              additionalProperties: false
          required:
            - receipt
            - reconciliationStatus
            - exceptionCount
            - underlyingSources
          additionalProperties: false
        bankEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: bank-reconciliation
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                accountId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                deltaMinor:
                  anyOf:
                    - type: string
                      pattern: ^(?:0|-?[1-9][0-9]{0,18})$
                    - type: "null"
                sourceRefs:
                  type: object
                  properties:
                    bank:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                        anchor:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - artifactId
                        - versionId
                        - sha256
                        - anchor
                      additionalProperties: false
                    ledger:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                        anchor:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - artifactId
                        - versionId
                        - sha256
                        - anchor
                      additionalProperties: false
                  required:
                    - bank
                    - ledger
                  additionalProperties: false
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - accountId
                - period
                - currency
                - state
                - deltaMinor
                - sourceRefs
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
        cutoffEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: cutoff-review
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                source:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                observedExceptionCount:
                  type: integer
                  minimum: 0
                  maximum: 200
                findings:
                  type: array
                  items:
                    type: object
                    properties:
                      entryId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      servicePeriod:
                        anyOf:
                          - type: string
                            pattern: ^\d{4}-(0[1-9]|1[0-2])$
                          - type: "null"
                      postingPeriod:
                        anyOf:
                          - type: string
                            pattern: ^\d{4}-(0[1-9]|1[0-2])$
                          - type: "null"
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                      status:
                        type: string
                        enum:
                          - unknown
                          - outside-period
                          - aligned
                          - cutoff-difference
                    required:
                      - entryId
                      - servicePeriod
                      - postingPeriod
                      - anchor
                      - status
                    additionalProperties: false
                  maxItems: 200
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - period
                - source
                - state
                - observedExceptionCount
                - findings
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
        subledgerEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: subledger-tie-out
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                controlGroup:
                  type: string
                  minLength: 1
                  maxLength: 100
                currency:
                  type: string
                  enum:
                    - USD
                    - CNY
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                observedDifferences:
                  type: integer
                  minimum: 0
                  maximum: 200
                sourceRefs:
                  type: object
                  properties:
                    subledger:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                      required:
                        - artifactId
                        - versionId
                        - sha256
                      additionalProperties: false
                    generalLedger:
                      type: object
                      properties:
                        artifactId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[0-9a-f]{64}$
                      required:
                        - artifactId
                        - versionId
                        - sha256
                      additionalProperties: false
                  required:
                    - subledger
                    - generalLedger
                  additionalProperties: false
                findings:
                  type: array
                  items:
                    type: object
                    properties:
                      accountRef:
                        type: string
                        minLength: 1
                        maxLength: 100
                      status:
                        type: string
                        enum:
                          - matched
                          - difference
                          - unknown
                          - missing-subledger
                          - missing-general-ledger
                      deltaMinor:
                        anyOf:
                          - type: string
                            pattern: ^(?:0|-?[1-9][0-9]{0,18})$
                          - type: "null"
                      subledgerAnchor:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 100
                          - type: "null"
                      generalLedgerAnchor:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 100
                          - type: "null"
                    required:
                      - accountRef
                      - status
                      - deltaMinor
                      - subledgerAnchor
                      - generalLedgerAnchor
                    additionalProperties: false
                  maxItems: 400
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - period
                - controlGroup
                - currency
                - state
                - observedDifferences
                - sourceRefs
                - findings
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
        journalEvidence:
          anyOf:
            - type: object
              properties:
                check:
                  type: string
                  const: journal-review
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                period:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])$
                source:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                state:
                  type: string
                  enum:
                    - evidence-ready
                    - unknown
                    - open-exceptions
                observedExceptions:
                  type: integer
                  minimum: 0
                  maximum: 200
                findings:
                  type: array
                  items:
                    type: object
                    properties:
                      entryId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      status:
                        type: string
                        enum:
                          - issue-open
                          - same-person
                          - review-unverified
                          - no-issue-recorded
                      journalAnchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                      reviewAnchor:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 100
                          - type: "null"
                    required:
                      - entryId
                      - status
                      - journalAnchor
                      - reviewAnchor
                    additionalProperties: false
                  maxItems: 200
                requiresHumanDecision:
                  type: boolean
                  const: true
              required:
                - check
                - projectId
                - period
                - source
                - state
                - observedExceptions
                - findings
                - requiresHumanDecision
              additionalProperties: false
            - type: "null"
      required:
        - period
        - scope
        - validation
        - requiresHumanDecision
        - summary
        - checks
        - riskFlags
        - financeEvidence
        - bankEvidence
        - cutoffEvidence
        - subledgerEvidence
        - journalEvidence
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S084 month-end evidence checklist

Call scripts/prepare.cjs with exact authorized PBC-to-ledger and optional independently checked bank, cutoff, subledger and journal evidence.

Evaluate each independent control only from its own evidence. All decisions remain human even when all four evidence checks are ready.
