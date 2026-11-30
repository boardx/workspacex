---
name: paid-ads
version: 0.1.0
capability_id: WX-WORK-S056
metadata:
  work:
    stableId: S056
    evalSuiteId: S056
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S056-paid-ads.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/ads/SKILL.md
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
            campaignRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-paid-campaign-envelope
          required:
            - projectId
            - campaignRef
            - intent
          additionalProperties: false
        cap:
          type: object
          properties:
            currency:
              type: string
              enum:
                - USD
                - CNY
            limitMinor:
              type: integer
              minimum: -9007199254740991
              maximum: 2000000000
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
            - currency
            - limitMinor
            - source
          additionalProperties: false
        reserve:
          type: object
          properties:
            currency:
              type: string
              enum:
                - USD
                - CNY
            amountMinor:
              anyOf:
                - type: integer
                  minimum: -9007199254740991
                  maximum: 2000000000
                - type: "null"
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
            - currency
            - amountMinor
            - source
          additionalProperties: false
        allocations:
          type: array
          items:
            type: object
            properties:
              lineId:
                type: string
                minLength: 1
                maxLength: 100
              channel:
                type: string
                enum:
                  - fixture-search
                  - fixture-social
                  - fixture-display
              currency:
                type: string
                enum:
                  - USD
                  - CNY
              dailyMinor:
                anyOf:
                  - type: integer
                    minimum: -9007199254740991
                    maximum: 2000000000
                  - type: "null"
              plannedDays:
                type: integer
                minimum: 1
                maximum: 90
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
              - lineId
              - channel
              - currency
              - dailyMinor
              - plannedDays
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - cap
        - reserve
        - allocations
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
            campaignRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-paid-campaign-envelope
          required:
            - projectId
            - campaignRef
            - intent
          additionalProperties: false
        cap:
          type: object
          properties:
            currency:
              type: string
              enum:
                - USD
                - CNY
            limitMinor:
              type: integer
              minimum: -9007199254740991
              maximum: 2000000000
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
            - currency
            - limitMinor
            - source
          additionalProperties: false
        reserve:
          type: object
          properties:
            currency:
              type: string
              enum:
                - USD
                - CNY
            amountMinor:
              anyOf:
                - type: integer
                  minimum: -9007199254740991
                  maximum: 2000000000
                - type: "null"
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
            - currency
            - amountMinor
            - source
          additionalProperties: false
        allocations:
          type: array
          items:
            type: object
            properties:
              lineId:
                type: string
                minLength: 1
                maxLength: 100
              channel:
                type: string
                enum:
                  - fixture-search
                  - fixture-social
                  - fixture-display
              currency:
                type: string
                enum:
                  - USD
                  - CNY
              dailyMinor:
                anyOf:
                  - type: integer
                    minimum: -9007199254740991
                    maximum: 2000000000
                  - type: "null"
              plannedDays:
                type: integer
                minimum: 1
                maximum: 90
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
              subtotalMinor:
                anyOf:
                  - type: integer
                    minimum: -9007199254740991
                    maximum: 9007199254740991
                  - type: "null"
            required:
              - lineId
              - channel
              - currency
              - dailyMinor
              - plannedDays
              - source
              - subtotalMinor
            additionalProperties: false
          minItems: 1
          maxItems: 40
        channelTotals:
          type: array
          items:
            type: object
            properties:
              channel:
                type: string
                enum:
                  - fixture-search
                  - fixture-social
                  - fixture-display
              knownSubtotalMinor:
                type: integer
                minimum: -9007199254740991
                maximum: 9007199254740991
              unresolvedLines:
                type: integer
                minimum: 0
                maximum: 40
            required:
              - channel
              - knownSubtotalMinor
              - unresolvedLines
            additionalProperties: false
          maxItems: 3
        reconciliation:
          type: object
          properties:
            state:
              type: string
              enum:
                - within-declared-cap-for-review
                - known-cap-exceeded
                - insufficient-budget-evidence
            knownLowerBoundMinor:
              type: integer
              minimum: -9007199254740991
              maximum: 9007199254740991
            totalPlannedMinor:
              anyOf:
                - type: integer
                  minimum: -9007199254740991
                  maximum: 9007199254740991
                - type: "null"
            remainingMinor:
              anyOf:
                - type: integer
                  minimum: -9007199254740991
                  maximum: 9007199254740991
                - type: "null"
            knownExcessMinor:
              type: integer
              minimum: -9007199254740991
              maximum: 9007199254740991
          required:
            - state
            - knownLowerBoundMinor
            - totalPlannedMinor
            - remainingMinor
            - knownExcessMinor
          additionalProperties: false
        unresolvedLineIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          maxItems: 40
        reserveUnknown:
          type: boolean
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: daily-plan-multiplied-by-declared-days
        validation:
          type: string
          const: matched-currencies-and-reconciled-declared-envelope
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: not-a-spending-authorization
        recommendation:
          type: string
          const: review-envelope-and-budget-evidence
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - cap
        - reserve
        - allocations
        - channelTotals
        - reconciliation
        - unresolvedLineIds
        - reserveUnknown
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S056 synthetic paid campaign envelope

Validate a bounded synthetic fixture and call reconcileCampaignEnvelope(input) in scripts/reconcile.cjs.

Keep the reserve, currency, planned units and evidence gaps explicit. Never substitute zero for unknown amounts.

Return a human review draft only. Do not spend, publish or contact a provider.
