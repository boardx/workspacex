---
name: attribution
version: 0.1.0
capability_id: WX-WORK-S058
metadata:
  work:
    stableId: S058
    evalSuiteId: S058
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S058-attribution.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/analytics/SKILL.md
        commit: 2bf95edb4ebd37198ab7fd18b99ba95c2145ec64
        license: MIT
        strategy: reference-only
        copied: false
      - repo: AgriciDaniel/claude-seo
        path: extensions/posthog/skills/seo-posthog/SKILL.md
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
            intent:
              type: string
              const: account-for-declared-conversion-touchpoints
          required:
            - projectId
            - intent
          additionalProperties: false
        snapshot:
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
            touchCoverage:
              type: string
              enum:
                - complete-fixture
                - partial-fixture
          required:
            - sourceId
            - versionId
            - sha256
            - anchor
            - touchCoverage
          additionalProperties: false
        model:
          type: string
          enum:
            - last-touch
            - last-non-direct-touch
        conversionWindow:
          type: object
          properties:
            from:
              type: string
              format: date-time
            to:
              type: string
              format: date-time
          required:
            - from
            - to
          additionalProperties: false
        lookbackHours:
          type: integer
          minimum: 1
          maximum: 2160
        conversions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 100
              journey:
                type: string
                pattern: ^fixture-[1-9]\d{0,7}$
              at:
                type: string
                format: date-time
            required:
              - id
              - journey
              - at
            additionalProperties: false
          maxItems: 120
        touches:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 100
              journey:
                type: string
                pattern: ^fixture-[1-9]\d{0,7}$
              at:
                type: string
                format: date-time
              channel:
                anyOf:
                  - type: string
                    enum:
                      - direct
                      - email
                      - search
                      - partner
                      - social
                      - other
                  - type: "null"
            required:
              - id
              - journey
              - at
              - channel
            additionalProperties: false
          maxItems: 240
      required:
        - syntheticOnly
        - scope
        - snapshot
        - model
        - conversionWindow
        - lookbackHours
        - conversions
        - touches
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
            intent:
              type: string
              const: account-for-declared-conversion-touchpoints
          required:
            - projectId
            - intent
          additionalProperties: false
        snapshot:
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
            touchCoverage:
              type: string
              enum:
                - complete-fixture
                - partial-fixture
          required:
            - sourceId
            - versionId
            - sha256
            - anchor
            - touchCoverage
          additionalProperties: false
        model:
          type: string
          enum:
            - last-touch
            - last-non-direct-touch
        conversionWindow:
          type: object
          properties:
            from:
              type: string
              format: date-time
            to:
              type: string
              format: date-time
          required:
            - from
            - to
          additionalProperties: false
        lookbackHours:
          type: integer
          minimum: 1
          maximum: 2160
        credits:
          type: array
          items:
            type: object
            properties:
              channel:
                type: string
                enum:
                  - direct
                  - email
                  - search
                  - partner
                  - social
                  - other
              conversions:
                type: integer
                minimum: 0
                maximum: 120
            required:
              - channel
              - conversions
            additionalProperties: false
          maxItems: 6
        ledger:
          type: array
          items:
            type: object
            properties:
              conversionId:
                type: string
                minLength: 1
                maxLength: 100
              status:
                type: string
                enum:
                  - credited
                  - no-qualifying-touch
                  - held-for-review
              channel:
                anyOf:
                  - type: string
                    enum:
                      - direct
                      - email
                      - search
                      - partner
                      - social
                      - other
                  - type: "null"
              lastTouchIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 240
              reason:
                anyOf:
                  - type: string
                    enum:
                      - partial-touch-coverage
                      - touch-at-conversion-time
                      - ambiguous-latest-touch
                      - latest-channel-unknown
                  - type: "null"
            required:
              - conversionId
              - status
              - channel
              - lastTouchIds
              - reason
            additionalProperties: false
          maxItems: 120
        totals:
          type: object
          properties:
            conversions:
              type: integer
              minimum: 0
              maximum: 120
            credited:
              type: integer
              minimum: 0
              maximum: 120
            unattributed:
              type: integer
              minimum: 0
              maximum: 120
            held:
              type: integer
              minimum: 0
              maximum: 120
          required:
            - conversions
            - credited
            - unattributed
            - held
          additionalProperties: false
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: one-credit-per-conversion
            - type: string
              const: declared-lookback-is-inclusive
        validation:
          type: string
          const: balanced-conversion-ledger
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: attribution-is-not-causality
        recommendation:
          type: string
          const: review-unattributed-and-held-conversions
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - snapshot
        - model
        - conversionWindow
        - lookbackHours
        - credits
        - ledger
        - totals
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S058 synthetic touchpoint attribution

Validate the bounded synthetic conversion and touchpoint fixture and call allocateAttribution(input) in scripts/allocate.cjs.

Apply the declared last-touch model, keep unresolved events visible, and reconcile each conversion once.

The output is an accounting draft for review, not a causal measurement or an instruction to change campaigns.
