---
name: interview-prep
version: 0.1.0
capability_id: WX-WORK-S130
metadata:
  work:
    stableId: S130
    evalSuiteId: S130
    domain: People & HR
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S130-interview-prep.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: human-resources/skills/interview-prep/SKILL.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: tuanductran/hr-skills
        path: skills/hr-interviewing/SKILL.md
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
        formatId:
          type: string
          minLength: 1
          maxLength: 100
        referenceBudgetMinutes:
          type: integer
          minimum: 1
          maximum: 120
        segments:
          type: array
          items:
            type: object
            properties:
              phase:
                type: string
                enum:
                  - welcome
                  - format-outline
                  - shared-materials
                  - candidate-questions
              plannedMinutes:
                type: integer
                minimum: 1
                maximum: 120
              minimumMinutes:
                type: integer
                minimum: 1
                maximum: 120
              reference:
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
              - phase
              - plannedMinutes
              - minimumMinutes
              - reference
            additionalProperties: false
          minItems: 1
          maxItems: 4
        materials:
          type: array
          items:
            type: object
            properties:
              formatId:
                type: string
                minLength: 1
                maxLength: 100
              phase:
                type: string
                enum:
                  - welcome
                  - format-outline
                  - shared-materials
                  - candidate-questions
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
              - formatId
              - phase
              - source
            additionalProperties: false
          maxItems: 16
      required:
        - syntheticOnly
        - formatId
        - referenceBudgetMinutes
        - segments
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        formatId:
          type: string
          minLength: 1
          maxLength: 100
        referenceBudgetMinutes:
          type: integer
          minimum: 1
          maximum: 120
        totalPlannedMinutes:
          type: integer
          exclusiveMinimum: 0
        availableMinutes:
          type: integer
        segments:
          type: array
          items:
            type: object
            properties:
              phase:
                type: string
                enum:
                  - welcome
                  - format-outline
                  - shared-materials
                  - candidate-questions
              plannedMinutes:
                type: integer
                minimum: 1
                maximum: 120
              minimumMinutes:
                type: integer
                minimum: 1
                maximum: 120
              reference:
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
              timeStatus:
                type: string
                enum:
                  - meets-minimum
                  - below-minimum
              materialStatus:
                type: string
                enum:
                  - exact-reference-present
                  - reference-missing
                  - reference-mismatch
            required:
              - phase
              - plannedMinutes
              - minimumMinutes
              - reference
              - timeStatus
              - materialStatus
            additionalProperties: false
          minItems: 1
          maxItems: 4
        status:
          type: string
          enum:
            - ready-for-format-review
            - format-review-held
        validation:
          type: string
          const: checked-format-budget-and-document-coordinates
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-shared-format-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: human-format-review-required
        recommendation:
          type: string
          const: review-shared-format-gaps
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - formatId
        - referenceBudgetMinutes
        - totalPlannedMinutes
        - availableMinutes
        - segments
        - status
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S130 synthetic interview format readiness

Validate synthetic fixtures and call reviewInterviewFormat(input) in scripts/review.cjs.

Compare format duration and fixed reference material coverage.

Return a shared format review only. Do not schedule interviews, select candidates or score people.
