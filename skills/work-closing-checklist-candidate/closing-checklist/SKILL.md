---
name: closing-checklist
version: 0.1.0
capability_id: WX-WORK-S122
metadata:
  work:
    stableId: S122
    evalSuiteId: S122
    domain: Legal & Compliance
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S122-closing-checklist.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/claude-for-legal
        path: corporate-legal/skills/closing-checklist/SKILL.md
        commit: 4a6c651889c97cc9140580363c73e0eb17379c2b
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: evolsb/claude-legal-skill
        path: skill.md
        commit: bca0d2e9d5ec81298ddfbfde78fa4f38fb4589b0
        license: MIT
        strategy: reference-only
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
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            handoffRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-closing-documents
          required:
            - projectId
            - handoffRef
            - intent
          additionalProperties: false
        checklistSource:
          type: object
          properties:
            sourceId:
              type: string
              minLength: 1
              maxLength: 100
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            anchor:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - sourceId
            - versionId
            - sha256
            - anchor
          additionalProperties: false
        requirements:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              phase:
                type: string
                enum:
                  - records
                  - handoff
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              required:
                type: boolean
              recordKind:
                type: string
                enum:
                  - document-copy
                  - record-index
                  - review-note
              expected:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
            required:
              - itemId
              - phase
              - ownerRef
              - required
              - recordKind
              - expected
            additionalProperties: false
          minItems: 1
          maxItems: 40
        receipts:
          type: array
          items:
            type: object
            properties:
              receiptId:
                type: string
                minLength: 1
                maxLength: 100
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              projectId:
                type: string
                minLength: 1
                maxLength: 100
              handoffRef:
                type: string
                minLength: 1
                maxLength: 100
              kind:
                type: string
                enum:
                  - document-copy
                  - record-index
                  - review-note
              status:
                type: string
                enum:
                  - readable-in-fixture
                  - pending-review
              evidence:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
            required:
              - receiptId
              - itemId
              - projectId
              - handoffRef
              - kind
              - status
              - evidence
            additionalProperties: false
          maxItems: 60
      required:
        - syntheticOnly
        - scope
        - checklistSource
        - requirements
        - receipts
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            handoffRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-closing-documents
          required:
            - projectId
            - handoffRef
            - intent
          additionalProperties: false
        checklistSource:
          type: object
          properties:
            sourceId:
              type: string
              minLength: 1
              maxLength: 100
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            anchor:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - sourceId
            - versionId
            - sha256
            - anchor
          additionalProperties: false
        phases:
          type: array
          items:
            type: object
            properties:
              phase:
                type: string
                enum:
                  - records
                  - handoff
              status:
                type: string
                enum:
                  - ready-for-document-review
                  - required-evidence-held
                  - prior-phase-held
              items:
                type: array
                items:
                  type: object
                  properties:
                    itemId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    phase:
                      type: string
                      enum:
                        - records
                        - handoff
                    ownerRef:
                      anyOf:
                        - type: string
                          minLength: 1
                          maxLength: 100
                        - type: "null"
                    required:
                      type: boolean
                    recordKind:
                      type: string
                      enum:
                        - document-copy
                        - record-index
                        - review-note
                    expected:
                      type: object
                      properties:
                        sourceId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        anchor:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - sourceId
                        - versionId
                        - sha256
                        - anchor
                      additionalProperties: false
                    status:
                      type: string
                      enum:
                        - exact-record-present
                        - exact-record-missing
                        - conflicting-exact-records
                        - pending-review
                        - owner-unknown
                    matchingReceipts:
                      type: array
                      items:
                        type: object
                        properties:
                          receiptId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          itemId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          projectId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          handoffRef:
                            type: string
                            minLength: 1
                            maxLength: 100
                          kind:
                            type: string
                            enum:
                              - document-copy
                              - record-index
                              - review-note
                          status:
                            type: string
                            enum:
                              - readable-in-fixture
                              - pending-review
                          evidence:
                            type: object
                            properties:
                              sourceId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              versionId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              sha256:
                                type: string
                                pattern: ^[a-f0-9]{64}$
                              anchor:
                                type: string
                                minLength: 1
                                maxLength: 100
                            required:
                              - sourceId
                              - versionId
                              - sha256
                              - anchor
                            additionalProperties: false
                        required:
                          - receiptId
                          - itemId
                          - projectId
                          - handoffRef
                          - kind
                          - status
                          - evidence
                        additionalProperties: false
                      maxItems: 60
                    staleOrMismatchedReceiptIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                      maxItems: 60
                  required:
                    - itemId
                    - phase
                    - ownerRef
                    - required
                    - recordKind
                    - expected
                    - status
                    - matchingReceipts
                    - staleOrMismatchedReceiptIds
                  additionalProperties: false
                minItems: 1
                maxItems: 40
            required:
              - phase
              - status
              - items
            additionalProperties: false
          minItems: 1
          maxItems: 2
        validation:
          type: string
          const: compared-records-against-the-versioned-checklist
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-document-evidence-only
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: no-transaction-clearance
        recommendation:
          type: string
          const: review-document-evidence-and-dependencies
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - checklistSource
        - phases
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S122 synthetic closing document checklist

Validate synthetic fixtures and call reviewClosingDocuments(input) in scripts/review.cjs.

Check exact declared document receipts and keep required gaps visible.

Do not determine legal or transaction readiness, close a transaction or contact outside parties.
