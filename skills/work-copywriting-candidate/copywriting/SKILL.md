---
name: copywriting
version: 0.1.0
capability_id: WX-WORK-S044
metadata:
  work:
    stableId: S044
    evalSuiteId: S044
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S044-copywriting.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/copywriting/SKILL.md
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
              const: draft-synthetic-product-microcopy
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        surface:
          type: string
          enum:
            - fixture-product-card
            - fixture-onboarding-note
        targetAction:
          type: string
          enum:
            - review-guide
            - review-checklist
        disclosurePolicy:
          type: string
          enum:
            - required-in-fixture
            - not-required-in-fixture
            - unknown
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
              anyOf:
                - type: string
                  minLength: 1
                  maxLength: 100
                - type: "null"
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
              role:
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
              reviewState:
                type: string
                enum:
                  - available-for-draft
                  - unresolved
              sourceText:
                type: string
                minLength: 1
                maxLength: 4000
              offset:
                type: integer
                minimum: 0
                maximum: 3999
            required:
              - fragmentId
              - role
              - text
              - source
              - reviewState
              - sourceText
              - offset
            additionalProperties: false
          minItems: 1
          maxItems: 20
        limits:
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
      required:
        - syntheticOnly
        - scope
        - surface
        - targetAction
        - disclosurePolicy
        - selection
        - fragments
        - limits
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
              const: draft-synthetic-product-microcopy
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        surface:
          type: string
          enum:
            - fixture-product-card
            - fixture-onboarding-note
        state:
          type: string
          enum:
            - draft-for-review
            - held-for-review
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
                    scalarCount:
                      type: integer
                      minimum: 1
                      maximum: 400
                  required:
                    - fragmentId
                    - text
                    - source
                    - scalarCount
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
                    scalarCount:
                      type: integer
                      minimum: 1
                      maximum: 400
                  required:
                    - fragmentId
                    - text
                    - source
                    - scalarCount
                  additionalProperties: false
                disclosure:
                  anyOf:
                    - type: object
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
                        scalarCount:
                          type: integer
                          minimum: 1
                          maximum: 400
                      required:
                        - fragmentId
                        - text
                        - source
                        - scalarCount
                      additionalProperties: false
                    - type: "null"
                nextStepText:
                  type: string
                  enum:
                    - Review the guide
                    - Review the checklist
              required:
                - headline
                - description
                - disclosure
                - nextStepText
              additionalProperties: false
            - type: "null"
        gaps:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    type: string
                    const: disclosure-policy-unknown
                required:
                  - kind
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    enum:
                      - fragment-missing
                      - fragment-unresolved
                      - fragment-over-budget
                  role:
                    type: string
                    enum:
                      - headline
                      - description
                      - disclosure
                required:
                  - kind
                  - role
                additionalProperties: false
          maxItems: 4
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-fragments-and-character-limits
        validation:
          type: string
          const: checked-selected-verbatim-fragments-and-required-disclosure
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: copy-not-approved
        recommendation:
          type: string
          const: review-copy-and-disclosure-evidence
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - surface
        - state
        - draft
        - gaps
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S044 synthetic product copy

Validate bounded synthetic excerpt fixtures and call draftProductCopy(input) in scripts/assemble.cjs.

Keep fixed copy roles, source fragments, character limits and required disclosure visible.

Return a human review draft only. Do not interpret legal disclosure obligations, publish, schedule or contact a provider.
