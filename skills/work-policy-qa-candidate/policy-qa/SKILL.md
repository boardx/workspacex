---
name: policy-qa
version: 0.1.0
capability_id: WX-WORK-S127
metadata:
  work:
    stableId: S127
    evalSuiteId: S127
    domain: People & HR
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S127-policy-q-and-a.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: human-resources/skills/policy-lookup/SKILL.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: tuanductran/hr-skills
        path: skills/hr-policy-management/SKILL.md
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
        workspaceId:
          type: string
          minLength: 1
          maxLength: 100
        question:
          type: object
          properties:
            key:
              type: string
              enum:
                - documentation-home
                - templates-location
                - help-channel
            locale:
              type: string
              enum:
                - en-US
                - zh-CN
          required:
            - key
            - locale
          additionalProperties: false
        documentIndex:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                enum:
                  - documentation-home
                  - templates-location
                  - help-channel
              locale:
                type: string
                enum:
                  - en-US
                  - zh-CN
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
              - key
              - locale
              - source
            additionalProperties: false
          maxItems: 6
        excerpts:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                enum:
                  - documentation-home
                  - templates-location
                  - help-channel
              locale:
                type: string
                enum:
                  - en-US
                  - zh-CN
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
              workspaceId:
                type: string
                minLength: 1
                maxLength: 100
              text:
                type: string
                minLength: 1
                maxLength: 600
            required:
              - key
              - locale
              - source
              - workspaceId
              - text
            additionalProperties: false
          maxItems: 12
      required:
        - syntheticOnly
        - workspaceId
        - question
        - documentIndex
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
        workspaceId:
          type: string
          minLength: 1
          maxLength: 100
        question:
          type: object
          properties:
            key:
              type: string
              enum:
                - documentation-home
                - templates-location
                - help-channel
            locale:
              type: string
              enum:
                - en-US
                - zh-CN
          required:
            - key
            - locale
          additionalProperties: false
        status:
          type: string
          enum:
            - documentation-excerpt
            - question-not-indexed
            - locale-not-indexed
            - exact-edition-unavailable
            - conflicting-excerpts
        answer:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 600
            - type: "null"
        citation:
          anyOf:
            - type: object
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
            - type: "null"
        validation:
          type: string
          const: matched-document-topic-locale-and-exact-edition
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-internal-documentation
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: no-personnel-determination
        recommendation:
          type: string
          const: ask-document-owner-if-source-is-unavailable-or-unclear
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - workspaceId
        - question
        - status
        - answer
        - citation
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S127 synthetic internal documentation Q&A

Validate synthetic fixtures and call answerDocumentationQuestion(input) in scripts/review.cjs.

Read the exact locale and edition of a synthetic documentation answer.

Return a documentation answer only. Do not decide individual eligibility, personnel matters or legal obligations.
