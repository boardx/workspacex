---
name: code-review
version: 0.2.0
capability_id: WX-WORK-S175
metadata:
  work:
    stableId: S175
    evalSuiteId: S175
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S175-code-review.md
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
        changeId:
          type: string
          pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
        revisionSha256:
          type: string
          pattern: ^[0-9a-f]{64}$
        requiredChecks:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              area:
                type: string
                enum:
                  - public-behavior
                  - error-handling
                  - compatibility
            required:
              - checkId
              - area
            additionalProperties: false
          minItems: 1
          maxItems: 30
        receipts:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              revisionSha256:
                type: string
                pattern: ^[0-9a-f]{64}$
              receiptSha256:
                type: string
                pattern: ^[0-9a-f]{64}$
              outcome:
                type: string
                enum:
                  - pass
                  - fail
                  - not-run
            required:
              - checkId
              - revisionSha256
              - receiptSha256
              - outcome
            additionalProperties: false
          maxItems: 30
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            revision:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            receipts:
              type: array
              items:
                type: object
                properties:
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 160
                  sha256:
                    type: string
                    pattern: ^[0-9a-f]{64}$
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - versionId
                  - sha256
                  - artifactId
                additionalProperties: false
              maxItems: 30
          required:
            - projectId
            - revision
            - receipts
          additionalProperties: false
      required:
        - syntheticOnly
        - changeId
        - revisionSha256
        - requiredChecks
        - receipts
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-functional-code-review-evidence
        changeId:
          type: string
          pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
        revisionSha256:
          type: string
          pattern: ^[0-9a-f]{64}$
        checks:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              area:
                type: string
                enum:
                  - public-behavior
                  - error-handling
                  - compatibility
              status:
                type: string
                enum:
                  - pass
                  - fail
                  - not-run
                  - missing-receipt
                  - stale-revision
              receipt:
                anyOf:
                  - type: object
                    properties:
                      checkId:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      revisionSha256:
                        type: string
                        pattern: ^[0-9a-f]{64}$
                      receiptSha256:
                        type: string
                        pattern: ^[0-9a-f]{64}$
                      outcome:
                        type: string
                        enum:
                          - pass
                          - fail
                          - not-run
                    required:
                      - checkId
                      - revisionSha256
                      - receiptSha256
                      - outcome
                    additionalProperties: false
                  - type: "null"
            required:
              - checkId
              - area
              - status
              - receipt
            additionalProperties: false
          minItems: 1
          maxItems: 30
        reviewState:
          type: string
          enum:
            - evidence-ready-for-review
            - needs-resolution
        humanDecisionRequired:
          type: boolean
          const: true
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            revision:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            receipts:
              type: array
              items:
                type: object
                properties:
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 160
                  sha256:
                    type: string
                    pattern: ^[0-9a-f]{64}$
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - versionId
                  - sha256
                  - artifactId
                additionalProperties: false
              maxItems: 30
          required:
            - projectId
            - revision
            - receipts
          additionalProperties: false
      required:
        - scope
        - changeId
        - revisionSha256
        - checks
        - reviewState
        - humanDecisionRequired
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S175 functional code review evidence draft

The worker passes current authorized revision and synthetic functional-check artifacts to scripts/trace.cjs.

Keep exact revision and result references and distinguish missing, stale and failed checks. Leave the review decision to a human.
