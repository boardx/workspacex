---
name: audit-support
version: 0.4.0
capability_id: WX-WORK-S086
metadata:
  work:
    stableId: S086
    evalSuiteId: S086
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S086-audit-support.md
        commit: a64a8f9c3f3187e13397fdb6cddcbbf37bb4c646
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
        projectId:
          type: string
          minLength: 1
          maxLength: 80
        reconciliation:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        modelAudit:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        reconciliationDraft:
          type: object
          properties:
            scope:
              type: string
              const: exact-key-reconciliation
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
                  key:
                    type: string
                    minLength: 1
                    maxLength: 80
                  status:
                    type: string
                    enum:
                      - matched
                      - mismatch
                      - unknown
                      - missing-ledger
                      - missing-statement
                  deltaMinorUnits:
                    anyOf:
                      - type: integer
                      - type: "null"
                  ledgerEvidence:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 80
                      - type: "null"
                  statementEvidence:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 80
                      - type: "null"
                required:
                  - key
                  - status
                  - deltaMinorUnits
                  - ledgerEvidence
                  - statementEvidence
                additionalProperties: false
            requiresReview:
              type: boolean
              const: true
            sources:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                ledger:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - versionId
                    - sha256
                    - artifactId
                  additionalProperties: false
                statement:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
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
                - ledger
                - statement
              additionalProperties: false
          required:
            - scope
            - currency
            - rows
            - requiresReview
            - sources
          additionalProperties: false
        modelAuditDraft:
          type: object
          properties:
            scope:
              type: string
              const: linear-sum-audit
            checks:
              type: array
              items:
                type: object
                properties:
                  cellId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  status:
                    type: string
                    enum:
                      - match
                      - formula-mismatch
                      - unknown
                  expected:
                    anyOf:
                      - type: integer
                      - type: "null"
                  reported:
                    anyOf:
                      - type: integer
                        minimum: -1000000000000
                        maximum: 1000000000000
                      - type: "null"
                  formulaEvidence:
                    type: string
                    minLength: 1
                    maxLength: 80
                  inputEvidence:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 80
                  unknownTerms:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 80
                required:
                  - cellId
                  - status
                  - expected
                  - reported
                  - formulaEvidence
                  - inputEvidence
                  - unknownTerms
                additionalProperties: false
            requiresReview:
              type: boolean
              const: true
            sources:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                model:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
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
                - model
              additionalProperties: false
          required:
            - scope
            - checks
            - requiresReview
            - sources
          additionalProperties: false
        documentReview:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        documentReviewDraft:
          type: object
          properties:
            scope:
              type: string
              const: exact-text-criteria-only
            artifactVersionId:
              type: string
              minLength: 1
              maxLength: 80
            contentHash:
              type: string
              pattern: ^[0-9a-f]{64}$
            reviewStandard:
              type: object
              properties:
                standardId:
                  type: string
                  minLength: 1
                  maxLength: 80
                standardVersion:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - standardId
                - standardVersion
              additionalProperties: false
            parseCoverage:
              type: number
              minimum: 0.95
              maximum: 1
            notReviewed:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 80
            criteria:
              type: array
              items:
                type: object
                properties:
                  criterionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  status:
                    type: string
                    enum:
                      - met
                      - not-met
                  anchor:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        maxLength: 500
                      absenceNote:
                        type: string
                        minLength: 1
                        maxLength: 500
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                required:
                  - criterionId
                  - status
                  - anchor
                additionalProperties: false
              minItems: 1
            status:
              type: string
              const: pending-review
            sources:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                document:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - versionId
                    - sha256
                    - artifactId
                  additionalProperties: false
                standard:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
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
                - document
                - standard
              additionalProperties: false
          required:
            - scope
            - artifactVersionId
            - contentHash
            - reviewStandard
            - parseCoverage
            - notReviewed
            - criteria
            - status
            - sources
          additionalProperties: false
        financeLedger:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        financeLedgerDraft:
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
      required:
        - projectId
        - reconciliation
        - modelAudit
        - reconciliationDraft
        - modelAuditDraft
        - documentReview
        - documentReviewDraft
        - financeLedger
        - financeLedgerDraft
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        projectId:
          type: string
          minLength: 1
          maxLength: 80
        reconciliation:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        modelAudit:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        reconciliationDraft:
          type: object
          properties:
            scope:
              type: string
              const: exact-key-reconciliation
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
                  key:
                    type: string
                    minLength: 1
                    maxLength: 80
                  status:
                    type: string
                    enum:
                      - matched
                      - mismatch
                      - unknown
                      - missing-ledger
                      - missing-statement
                  deltaMinorUnits:
                    anyOf:
                      - type: integer
                      - type: "null"
                  ledgerEvidence:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 80
                      - type: "null"
                  statementEvidence:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 80
                      - type: "null"
                required:
                  - key
                  - status
                  - deltaMinorUnits
                  - ledgerEvidence
                  - statementEvidence
                additionalProperties: false
            requiresReview:
              type: boolean
              const: true
            sources:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                ledger:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - versionId
                    - sha256
                    - artifactId
                  additionalProperties: false
                statement:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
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
                - ledger
                - statement
              additionalProperties: false
          required:
            - scope
            - currency
            - rows
            - requiresReview
            - sources
          additionalProperties: false
        modelAuditDraft:
          type: object
          properties:
            scope:
              type: string
              const: linear-sum-audit
            checks:
              type: array
              items:
                type: object
                properties:
                  cellId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  status:
                    type: string
                    enum:
                      - match
                      - formula-mismatch
                      - unknown
                  expected:
                    anyOf:
                      - type: integer
                      - type: "null"
                  reported:
                    anyOf:
                      - type: integer
                        minimum: -1000000000000
                        maximum: 1000000000000
                      - type: "null"
                  formulaEvidence:
                    type: string
                    minLength: 1
                    maxLength: 80
                  inputEvidence:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 80
                  unknownTerms:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 80
                required:
                  - cellId
                  - status
                  - expected
                  - reported
                  - formulaEvidence
                  - inputEvidence
                  - unknownTerms
                additionalProperties: false
            requiresReview:
              type: boolean
              const: true
            sources:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                model:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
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
                - model
              additionalProperties: false
          required:
            - scope
            - checks
            - requiresReview
            - sources
          additionalProperties: false
        documentReview:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        documentReviewDraft:
          type: object
          properties:
            scope:
              type: string
              const: exact-text-criteria-only
            artifactVersionId:
              type: string
              minLength: 1
              maxLength: 80
            contentHash:
              type: string
              pattern: ^[0-9a-f]{64}$
            reviewStandard:
              type: object
              properties:
                standardId:
                  type: string
                  minLength: 1
                  maxLength: 80
                standardVersion:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - standardId
                - standardVersion
              additionalProperties: false
            parseCoverage:
              type: number
              minimum: 0.95
              maximum: 1
            notReviewed:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 80
            criteria:
              type: array
              items:
                type: object
                properties:
                  criterionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  status:
                    type: string
                    enum:
                      - met
                      - not-met
                  anchor:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        maxLength: 500
                      absenceNote:
                        type: string
                        minLength: 1
                        maxLength: 500
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                required:
                  - criterionId
                  - status
                  - anchor
                additionalProperties: false
              minItems: 1
            status:
              type: string
              const: pending-review
            sources:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                document:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                    artifactId:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - versionId
                    - sha256
                    - artifactId
                  additionalProperties: false
                standard:
                  type: object
                  properties:
                    versionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    sha256:
                      type: string
                      pattern: ^[0-9a-f]{64}$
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
                - document
                - standard
              additionalProperties: false
          required:
            - scope
            - artifactVersionId
            - contentHash
            - reviewStandard
            - parseCoverage
            - notReviewed
            - criteria
            - status
            - sources
          additionalProperties: false
        financeLedger:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        financeLedgerDraft:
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
        status:
          type: string
          const: pending-review
        receiptCoverage:
          type: string
          const: four-scoped-drafts
        financeGate:
          type: string
          const: block
      required:
        - projectId
        - reconciliation
        - modelAudit
        - reconciliationDraft
        - modelAuditDraft
        - documentReview
        - documentReviewDraft
        - financeLedger
        - financeLedgerDraft
        - status
        - receiptCoverage
        - financeGate
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# W038 partial audit evidence draft with finance reconciliation

Use the worker-verified receipts and call prepare(input) in scripts/prepare.cjs.

Keep the four scoped drafts separate and preserve the blocked finance gate and uncovered rule families. Do not approve or produce an audit opinion.
