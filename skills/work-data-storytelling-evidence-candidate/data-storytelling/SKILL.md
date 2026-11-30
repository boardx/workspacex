---
name: data-storytelling
version: 0.2.0
capability_id: WX-WORK-S172
metadata:
  work:
    stableId: S172
    evalSuiteId: S172
    domain: Data
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S172-data-storytelling.md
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
        question:
          type: string
          minLength: 1
          maxLength: 500
        audience:
          type: object
          properties:
            level:
              type: string
              enum:
                - exec
                - manager
                - practitioner
            numeracy:
              type: string
              enum:
                - low
                - high
            timeBudget:
              type: string
              enum:
                - 60s
                - 5min
                - deep
          required:
            - level
            - numeracy
            - timeBudget
          additionalProperties: false
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        format:
          type: string
          const: narrative-md
        scope:
          type: string
          const: synthetic-linked-evidence-gap
        projectId:
          type: string
          pattern: ^[A-Za-z0-9_-]{1,160}$
        upstream:
          type: object
          properties:
            S171:
              type: object
              properties:
                trialRunId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
            S063:
              type: object
              properties:
                trialRunId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
          required:
            - S171
            - S063
          additionalProperties: false
        unansweredQuestionIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z0-9_-]{1,160}$
          minItems: 1
          maxItems: 8
      required:
        - question
        - audience
        - locale
        - format
        - scope
        - projectId
        - upstream
        - unansweredQuestionIds
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-linked-evidence-gap
        projectId:
          type: string
          pattern: ^[A-Za-z0-9_-]{1,160}$
        upstream:
          type: object
          properties:
            S171:
              type: object
              properties:
                trialRunId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
            S063:
              type: object
              properties:
                trialRunId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,160}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
          required:
            - S171
            - S063
          additionalProperties: false
        unansweredQuestionIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z0-9_-]{1,160}$
          minItems: 1
          maxItems: 8
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        mode:
          type: string
          const: evidence-readout
        governingMessage:
          type: object
          properties:
            text:
              type: string
            messageKind:
              type: string
              const: no-conclusion
            assertionStrength:
              type: string
              const: hypothesis
          required:
            - text
            - messageKind
            - assertionStrength
          additionalProperties: false
        beats:
          type: array
          items:
            not: {}
          maxItems: 0
        rendered:
          type: string
        requiresHumanReview:
          type: boolean
          const: true
      required:
        - scope
        - projectId
        - upstream
        - unansweredQuestionIds
        - locale
        - mode
        - governingMessage
        - beats
        - rendered
        - requiresHumanReview
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S172 linked evidence gap narrative

Call draft(input) in scripts/story.cjs only for a server-resolved linked S171 review and S063 gap report.

Retain unresolved identifiers and exact receipts. Render only a no-conclusion statement.
