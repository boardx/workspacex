---
name: post-merger-integration
version: 0.1.0
capability_id: WX-WORK-S123
metadata:
  work:
    stableId: S123
    evalSuiteId: S123
    domain: Legal & Compliance
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S123-post-merger-integration.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/claude-for-legal
        path: corporate-legal/skills/integration-management/SKILL.md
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
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        planSource:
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
        tasks:
          type: array
          items:
            type: object
            properties:
              taskId:
                type: string
                minLength: 1
                maxLength: 100
              stream:
                type: string
                enum:
                  - records
                  - operations
                  - reporting
              ownerRole:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              prerequisites:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 20
              expectedEvidence:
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
              - taskId
              - stream
              - ownerRole
              - prerequisites
              - expectedEvidence
            additionalProperties: false
          minItems: 1
          maxItems: 40
        receipts:
          type: array
          items:
            type: object
            properties:
              projectId:
                type: string
                minLength: 1
                maxLength: 100
              taskId:
                type: string
                minLength: 1
                maxLength: 100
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
              - projectId
              - taskId
              - evidence
            additionalProperties: false
          maxItems: 40
      required:
        - syntheticOnly
        - projectId
        - planSource
        - tasks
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
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        planSource:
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
        tasks:
          type: array
          items:
            type: object
            properties:
              taskId:
                type: string
                minLength: 1
                maxLength: 100
              stream:
                type: string
                enum:
                  - records
                  - operations
                  - reporting
              ownerRole:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              prerequisites:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 20
              expectedEvidence:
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
                  - ready-for-review
                  - evidence-missing
                  - evidence-mismatch
                  - owner-role-unknown
                  - prerequisites-held
              blockedBy:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 20
              observedEvidence:
                anyOf:
                  - type: object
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
                  - type: "null"
            required:
              - taskId
              - stream
              - ownerRole
              - prerequisites
              - expectedEvidence
              - status
              - blockedBy
              - observedEvidence
            additionalProperties: false
          minItems: 1
          maxItems: 40
        validation:
          type: string
          const: exact-coordinates-and-dependency-order-checked
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-operational-records-only
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: review-draft-no-actions
        recommendation:
          type: string
          const: review-gaps-before-manually-assigning-work
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - projectId
        - planSource
        - tasks
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S123 synthetic integration dependency review

Validate synthetic fixtures and call planIntegrationReview(input) in scripts/review.cjs.

Check exact source coordinates and respect predecessor holds.

Return a review draft only. Do not determine legal readiness, perform assignments or contact outside parties.
