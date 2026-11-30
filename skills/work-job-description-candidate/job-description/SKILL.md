---
name: job-description
version: 0.1.0
capability_id: WX-WORK-S128
metadata:
  work:
    stableId: S128
    evalSuiteId: S128
    domain: People & HR
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S128-job-description-builder.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: small-business/skills/job-post-builder/SKILL.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: tuanductran/hr-skills
        path: skills/hr-job-description/SKILL.md
        commit: 8b379bdc8c1c896651b9bf2e67b69a14f307fb65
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
        roleDraftId:
          type: string
          minLength: 1
          maxLength: 100
        sections:
          type: array
          items:
            type: object
            properties:
              section:
                type: string
                enum:
                  - purpose
                  - responsibilities
                  - team-context
                  - process-overview
              source:
                type: object
                properties:
                  documentId:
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
                  - documentId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
            required:
              - section
              - source
            additionalProperties: false
          minItems: 2
          maxItems: 4
        excerpts:
          type: array
          items:
            type: object
            properties:
              section:
                type: string
                enum:
                  - purpose
                  - responsibilities
                  - team-context
                  - process-overview
              source:
                type: object
                properties:
                  documentId:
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
                  - documentId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
              roleDraftId:
                type: string
                minLength: 1
                maxLength: 100
              text:
                type: string
                minLength: 1
                maxLength: 600
            required:
              - section
              - source
              - roleDraftId
              - text
            additionalProperties: false
          maxItems: 20
      required:
        - syntheticOnly
        - roleDraftId
        - sections
        - excerpts
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        roleDraftId:
          type: string
          minLength: 1
          maxLength: 100
        sections:
          type: array
          items:
            type: object
            properties:
              section:
                type: string
                enum:
                  - purpose
                  - responsibilities
                  - team-context
                  - process-overview
              source:
                type: object
                properties:
                  documentId:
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
                  - documentId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
              status:
                type: string
                enum:
                  - draft-text
                  - missing
                  - source-mismatch
                  - conflicting-text
              text:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 600
                  - type: "null"
            required:
              - section
              - source
              - status
              - text
            additionalProperties: false
          minItems: 2
          maxItems: 4
        status:
          type: string
          enum:
            - ready-for-internal-review
            - incomplete-draft
        validation:
          type: string
          const: checked-document-scope-and-exact-section-coordinates
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-role-document-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: human-description-review-required
        recommendation:
          type: string
          const: review-draft-and-supply-unresolved-sections
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - roleDraftId
        - sections
        - status
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S128 synthetic job-description draft

Validate synthetic fixtures and call assembleDescription(input) in scripts/review.cjs.

Assemble only exact, non-conflicting provided sections.

Return an internal draft only. Do not publish, assess people or add missing claims.
