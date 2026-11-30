---
name: ad-creative
version: 0.1.0
capability_id: WX-WORK-S057
metadata:
  work:
    stableId: S057
    evalSuiteId: S057
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S057-ad-creative.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/ad-creative/SKILL.md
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
              const: review-synthetic-creative-variants
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        placement:
          type: string
          const: synthetic-card
        axis:
          type: string
          enum:
            - headline
            - description
        budgets:
          type: object
          properties:
            headline:
              type: integer
              minimum: 1
              maximum: 400
            description:
              type: integer
              minimum: 1
              maximum: 400
            disclosure:
              type: integer
              minimum: 1
              maximum: 400
          required:
            - headline
            - description
            - disclosure
          additionalProperties: false
        fragments:
          type: array
          items:
            type: object
            properties:
              fragmentId:
                type: string
                minLength: 1
                maxLength: 100
              slot:
                type: string
                enum:
                  - headline
                  - description
                  - disclosure
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
              contextText:
                type: string
                minLength: 1
                maxLength: 4000
              offset:
                type: integer
                minimum: 0
                maximum: 3999
            required:
              - fragmentId
              - slot
              - text
              - source
              - contextText
              - offset
            additionalProperties: false
          minItems: 3
          maxItems: 30
        control:
          type: object
          properties:
            headline:
              type: string
              minLength: 1
              maxLength: 100
            description:
              type: string
              minLength: 1
              maxLength: 100
            disclosure:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - headline
            - description
            - disclosure
          additionalProperties: false
        alternatives:
          type: array
          items:
            type: object
            properties:
              variantId:
                type: string
                minLength: 1
                maxLength: 100
              selection:
                type: object
                properties:
                  headline:
                    type: string
                    minLength: 1
                    maxLength: 100
                  description:
                    type: string
                    minLength: 1
                    maxLength: 100
                  disclosure:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - headline
                  - description
                  - disclosure
                additionalProperties: false
            required:
              - variantId
              - selection
            additionalProperties: false
          minItems: 1
          maxItems: 10
      required:
        - syntheticOnly
        - scope
        - placement
        - axis
        - budgets
        - fragments
        - control
        - alternatives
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
              const: review-synthetic-creative-variants
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        placement:
          type: string
          const: synthetic-card
        axis:
          type: string
          enum:
            - headline
            - description
        control:
          type: object
          properties:
            headline:
              type: object
              properties:
                fragmentId:
                  type: string
                  minLength: 1
                  maxLength: 100
                text:
                  type: string
                  minLength: 1
                  maxLength: 400
                  pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
                - fragmentId
                - text
                - source
              additionalProperties: false
            description:
              type: object
              properties:
                fragmentId:
                  type: string
                  minLength: 1
                  maxLength: 100
                text:
                  type: string
                  minLength: 1
                  maxLength: 400
                  pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
                - fragmentId
                - text
                - source
              additionalProperties: false
            disclosure:
              type: object
              properties:
                fragmentId:
                  type: string
                  minLength: 1
                  maxLength: 100
                text:
                  type: string
                  minLength: 1
                  maxLength: 400
                  pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
                - fragmentId
                - text
                - source
              additionalProperties: false
          required:
            - headline
            - description
            - disclosure
          additionalProperties: false
        alternatives:
          type: array
          items:
            type: object
            properties:
              variantId:
                type: string
                minLength: 1
                maxLength: 100
              status:
                type: string
                enum:
                  - draft-for-review
                  - hold-for-review
              draft:
                anyOf:
                  - type: object
                    properties:
                      headline:
                        type: object
                        properties:
                          fragmentId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          text:
                            type: string
                            minLength: 1
                            maxLength: 400
                            pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
                          - fragmentId
                          - text
                          - source
                        additionalProperties: false
                      description:
                        type: object
                        properties:
                          fragmentId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          text:
                            type: string
                            minLength: 1
                            maxLength: 400
                            pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
                          - fragmentId
                          - text
                          - source
                        additionalProperties: false
                      disclosure:
                        type: object
                        properties:
                          fragmentId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          text:
                            type: string
                            minLength: 1
                            maxLength: 400
                            pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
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
                          - fragmentId
                          - text
                          - source
                        additionalProperties: false
                    required:
                      - headline
                      - description
                      - disclosure
                    additionalProperties: false
                  - type: "null"
              flags:
                type: array
                items:
                  type: string
                  enum:
                    - no-effective-axis-change
                    - uncontrolled-slot-change
                    - slot-over-budget
                maxItems: 3
            required:
              - variantId
              - status
              - draft
              - flags
            additionalProperties: false
          minItems: 1
          maxItems: 10
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: single-variable-synthetic-placement
        validation:
          type: string
          const: checked-verbatim-fragments-fixed-slots-and-budgets
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: no-market-performance-measured
        recommendation:
          type: string
          const: review-creative-evidence-and-controls
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - placement
        - axis
        - control
        - alternatives
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S057 synthetic creative comparison

Validate bounded synthetic excerpt fixtures and call assembleCreativeComparison(input) in scripts/assemble.cjs.

Hold any alternative that changes fixed slots, lacks an effective difference or exceeds a declared placement budget.

Return a human review draft only. Do not contact a provider, create a campaign, choose an audience or run an experiment.
