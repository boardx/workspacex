---
name: audit-support
version: 0.3.0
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
      required:
        - projectId
        - reconciliation
        - modelAudit
        - reconciliationDraft
        - modelAuditDraft
        - documentReview
        - documentReviewDraft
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
        status:
          type: string
          const: pending-review
        missingChecks:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: S158
      required:
        - projectId
        - reconciliation
        - modelAudit
        - reconciliationDraft
        - modelAuditDraft
        - documentReview
        - documentReviewDraft
        - status
        - missingChecks
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# W038 partial audit evidence draft with document review

Use the worker-verified receipts and call prepare(input) in scripts/prepare.cjs.

Keep checks separate and mark S158 as missing. Do not approve or produce an audit opinion.
