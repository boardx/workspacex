---
name: document-review
version: 2.1.0
capability_id: WX-WORK-S014
metadata:
  work:
    stableId: S014
    evalSuiteId: S014
    domain: Shared
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S014-document-review.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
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
        artifactVersionId:
          type: string
          minLength: 1
          maxLength: 80
        contentHash:
          type: string
          pattern: ^[0-9a-f]{64}$
        expectedBlockIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          minItems: 1
          maxItems: 100
        blocks:
          type: array
          items:
            type: object
            properties:
              blockId:
                type: string
                minLength: 1
                maxLength: 80
              text:
                type: string
                minLength: 1
                maxLength: 500
            required:
              - blockId
              - text
            additionalProperties: false
          maxItems: 100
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
            criteria:
              type: array
              items:
                type: object
                properties:
                  criterionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  blockId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  requiredText:
                    type: string
                    minLength: 1
                    maxLength: 500
                  defaultSeverity:
                    type: string
                    enum:
                      - blocker
                      - major
                      - minor
                required:
                  - criterionId
                  - blockId
                  - requiredText
                  - defaultSeverity
                additionalProperties: false
              minItems: 1
              maxItems: 50
          required:
            - standardId
            - standardVersion
            - criteria
          additionalProperties: false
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
        - syntheticOnly
        - artifactVersionId
        - contentHash
        - expectedBlockIds
        - blocks
        - reviewStandard
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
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
        dispositionScope:
          type: string
          const: explicit-criteria-only
        findings:
          type: array
          items:
            type: object
            properties:
              criterionId:
                type: string
                minLength: 1
                maxLength: 80
              severity:
                type: string
                enum:
                  - blocker
                  - major
                  - minor
              status:
                type: string
                const: open
              anchor:
                type: object
                properties:
                  blockId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  quote:
                    type: string
                    const: ""
                  absenceNote:
                    type: string
                    minLength: 1
                    maxLength: 500
                required:
                  - blockId
                  - quote
                  - absenceNote
                additionalProperties: false
              requiredOutcome:
                type: string
                minLength: 1
                maxLength: 500
            required:
              - criterionId
              - severity
              - status
              - anchor
              - requiredOutcome
            additionalProperties: false
        recommendedDisposition:
          type: string
          enum:
            - revise
            - approve-with-changes
            - approve-recommended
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
        - dispositionScope
        - findings
        - recommendedDisposition
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S014 synthetic exact-text document review

Call review(input) in scripts/review.cjs with server-bound document lines and a versioned standard. Preserve source locators and pending review.

The digest is SHA-256 of the UTF-8 JSON serialization of [expectedBlockIds, blocks].

Keep exact evidence or an absence marker and preserve the standard's required severity. Compute only an explicit-criteria disposition. Refuse insufficient coverage or missing standards. The candidate remains pending review.
