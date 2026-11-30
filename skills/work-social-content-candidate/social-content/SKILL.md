---
name: social-content
version: 0.1.0
capability_id: WX-WORK-S053
metadata:
  work:
    stableId: S053
    evalSuiteId: S053
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S053-social-content.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/social/SKILL.md
        commit: 2bf95edb4ebd37198ab7fd18b99ba95c2145ec64
        license: MIT
        strategy: reference-only
        copied: false
      - repo: AgriciDaniel/claude-seo
        path: skills/seo-content/SKILL.md
        commit: 5d7d85ef32ade08dd4265cb678af8357ca6e6098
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
            briefId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: draft-synthetic-social-content
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        titleFactId:
          type: string
          minLength: 1
          maxLength: 100
        facts:
          type: array
          items:
            type: object
            properties:
              factId:
                type: string
                minLength: 1
                maxLength: 100
              required:
                type: boolean
              quote:
                type: string
                minLength: 1
                maxLength: 400
                pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
              sourceText:
                type: string
                minLength: 1
                maxLength: 4000
              offset:
                type: integer
                minimum: 0
                maximum: 3999
              source:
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
              - factId
              - required
              - quote
              - sourceText
              - offset
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 20
        variants:
          type: array
          items:
            type: object
            properties:
              channel:
                type: string
                enum:
                  - compact-feed
                  - community-note
              maxScalars:
                type: integer
                minimum: 1
                maximum: 1200
            required:
              - channel
              - maxScalars
            additionalProperties: false
          minItems: 1
          maxItems: 2
      required:
        - syntheticOnly
        - scope
        - titleFactId
        - facts
        - variants
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 160
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            briefId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: draft-synthetic-social-content
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        variants:
          type: array
          items:
            type: object
            properties:
              channel:
                type: string
                enum:
                  - compact-feed
                  - community-note
              maxScalars:
                type: integer
                minimum: 1
                maximum: 1200
              state:
                type: string
                enum:
                  - draft-for-review
                  - required-content-over-budget
              text:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 2400
                  - type: "null"
              scalarCount:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 1200
                  - type: "null"
              coveredFacts:
                type: array
                items:
                  type: object
                  properties:
                    factId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    source:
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
                    - factId
                    - source
                  additionalProperties: false
                maxItems: 20
              omittedOptionalFactIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 20
              requiredFactIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                minItems: 1
                maxItems: 20
            required:
              - channel
              - maxScalars
              - state
              - text
              - scalarCount
              - coveredFacts
              - omittedOptionalFactIds
              - requiredFactIds
            additionalProperties: false
          minItems: 1
          maxItems: 2
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: fixture-channel-budgets-in-unicode-scalars
        validation:
          type: string
          const: compared-verbatim-fixture-anchors-and-budget
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: publication-not-authorized
        recommendation:
          type: string
          const: review-drafts-and-required-evidence
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - variants
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S053 synthetic social content variants

Validate bounded synthetic excerpt fixtures and call assembleSocialDrafts(input) in scripts/assemble.cjs.

Keep required quotes verbatim, preserve source coordinates and hold oversize variants.

Return drafts for human review only. Do not publish, schedule or contact a platform.
