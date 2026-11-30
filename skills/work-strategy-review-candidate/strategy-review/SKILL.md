---
name: strategy-review
version: 1.0.1
capability_id: WX-WORK-S195
metadata:
  work:
    stableId: S195
    evalSuiteId: S195
    domain: Executive
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S195-strategy-review.md
        commit: f8ced9185840656a825185d21b778c2d77b95da9
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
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
        strategy:
          type: object
          properties:
            compatibility:
              type: string
              const: S195-synthetic-strategy-v1
            horizon:
              type: object
              properties:
                start:
                  type: string
                  pattern: ^20\d{2}-\d{2}-\d{2}$
                end:
                  type: string
                  pattern: ^20\d{2}-\d{2}-\d{2}$
              required:
                - start
                - end
              additionalProperties: false
            kernel:
              type: object
              properties:
                diagnosis:
                  anyOf:
                    - type: string
                      pattern: ^section:[A-Za-z0-9_-]{1,80}$
                    - type: "null"
                guidingPolicy:
                  anyOf:
                    - type: string
                      pattern: ^section:[A-Za-z0-9_-]{1,80}$
                    - type: "null"
                explicitTradeoffs:
                  type: array
                  items:
                    type: string
                    pattern: ^section:[A-Za-z0-9_-]{1,80}$
                  maxItems: 20
                coherentActions:
                  anyOf:
                    - type: string
                      pattern: ^section:[A-Za-z0-9_-]{1,80}$
                    - type: "null"
              required:
                - diagnosis
                - guidingPolicy
                - explicitTradeoffs
                - coherentActions
              additionalProperties: false
            priorities:
              type: array
              items:
                type: object
                properties:
                  priorityId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  anchor:
                    type: string
                    pattern: ^section:[A-Za-z0-9_-]{1,80}$
                  minimumShareBps:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 10000
                      - type: "null"
                required:
                  - priorityId
                  - anchor
                  - minimumShareBps
                additionalProperties: false
              minItems: 1
              maxItems: 10
            bets:
              type: array
              items:
                type: object
                properties:
                  betId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  leadingIndicator:
                    anyOf:
                      - type: string
                        pattern: ^section:[A-Za-z0-9_-]{1,80}$
                      - type: "null"
                  killCriterion:
                    anyOf:
                      - type: string
                        pattern: ^section:[A-Za-z0-9_-]{1,80}$
                      - type: "null"
                  reviewDate:
                    anyOf:
                      - type: string
                        pattern: ^20\d{2}-\d{2}-\d{2}$
                      - type: "null"
                  owner:
                    anyOf:
                      - type: string
                        pattern: ^section:[A-Za-z0-9_-]{1,80}$
                      - type: "null"
                required:
                  - betId
                  - leadingIndicator
                  - killCriterion
                  - reviewDate
                  - owner
                additionalProperties: false
              maxItems: 20
          required:
            - compatibility
            - horizon
            - kernel
            - priorities
            - bets
          additionalProperties: false
        budget:
          type: object
          properties:
            compatibility:
              type: string
              const: S195-synthetic-budget-v1
            currency:
              type: string
              enum:
                - CNY
                - USD
            rows:
              type: array
              items:
                type: object
                properties:
                  priorityId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  quantity:
                    type: integer
                    minimum: 0
                    maximum: 1000000000
                required:
                  - priorityId
                  - quantity
                additionalProperties: false
              minItems: 1
              maxItems: 100
            source:
              type: object
              properties:
                artifactId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
          required:
            - compatibility
            - currency
            - rows
            - source
          additionalProperties: false
        headcount:
          type: object
          properties:
            compatibility:
              type: string
              const: S195-synthetic-headcount-v1
            unit:
              type: string
              const: fte-hundredths
            rows:
              type: array
              items:
                type: object
                properties:
                  priorityId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  quantity:
                    type: integer
                    minimum: 0
                    maximum: 1000000000
                required:
                  - priorityId
                  - quantity
                additionalProperties: false
              minItems: 1
              maxItems: 100
            source:
              type: object
              properties:
                artifactId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
          required:
            - compatibility
            - unit
            - rows
            - source
          additionalProperties: false
        source:
          type: object
          properties:
            artifactId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - artifactId
            - versionId
            - sha256
          additionalProperties: false
      required:
        - syntheticOnly
        - strategy
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            status:
              type: string
              const: draft
            sensitivity:
              type: string
              const: exec-confidential
            source:
              type: object
              properties:
                artifactId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
            allocations:
              type: object
              properties:
                budget:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,120}$
                    versionId:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,120}$
                    sha256:
                      type: string
                      pattern: ^[a-f0-9]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
                headcount:
                  type: object
                  properties:
                    artifactId:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,120}$
                    versionId:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,120}$
                    sha256:
                      type: string
                      pattern: ^[a-f0-9]{64}$
                  required:
                    - artifactId
                    - versionId
                    - sha256
                  additionalProperties: false
              additionalProperties: false
            horizon:
              type: object
              properties:
                start:
                  type: string
                  pattern: ^20\d{2}-\d{2}-\d{2}$
                end:
                  type: string
                  pattern: ^20\d{2}-\d{2}-\d{2}$
              required:
                - start
                - end
              additionalProperties: false
            kernel:
              type: object
              properties:
                diagnosis:
                  type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - present
                        - weak
                        - missing
                    anchor:
                      anyOf:
                        - type: string
                          pattern: ^section:[A-Za-z0-9_-]{1,80}$
                        - type: "null"
                  required:
                    - state
                    - anchor
                  additionalProperties: false
                guidingPolicy:
                  type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - present
                        - weak
                        - missing
                    anchor:
                      anyOf:
                        - type: string
                          pattern: ^section:[A-Za-z0-9_-]{1,80}$
                        - type: "null"
                    explicitTradeoffs:
                      type: array
                      items:
                        type: string
                        pattern: ^section:[A-Za-z0-9_-]{1,80}$
                      maxItems: 20
                  required:
                    - state
                    - anchor
                    - explicitTradeoffs
                  additionalProperties: false
                coherentActions:
                  type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - present
                        - weak
                        - missing
                    anchor:
                      anyOf:
                        - type: string
                          pattern: ^section:[A-Za-z0-9_-]{1,80}$
                        - type: "null"
                  required:
                    - state
                    - anchor
                  additionalProperties: false
              required:
                - diagnosis
                - guidingPolicy
                - coherentActions
              additionalProperties: false
            statedVsRevealed:
              type: array
              items:
                type: object
                properties:
                  priorityId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  anchor:
                    type: string
                    pattern: ^section:[A-Za-z0-9_-]{1,80}$
                  minimumShareBps:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 10000
                      - type: "null"
                  budgetShare:
                    anyOf:
                      - type: number
                        minimum: 0
                        maximum: 1
                      - type: string
                        const: not-visible
                  headcountShare:
                    anyOf:
                      - type: number
                        minimum: 0
                        maximum: 1
                      - type: string
                        const: not-visible
                  gap:
                    type: string
                    enum:
                      - aligned
                      - under-resourced
                      - cannot-assess
                required:
                  - priorityId
                  - anchor
                  - minimumShareBps
                  - budgetShare
                  - headcountShare
                  - gap
                additionalProperties: false
              minItems: 1
              maxItems: 10
            undeclaredAllocation:
              type: array
              items:
                type: object
                properties:
                  priorityId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  budgetShare:
                    anyOf:
                      - type: number
                        minimum: 0
                        maximum: 1
                      - type: string
                        const: not-visible
                  headcountShare:
                    anyOf:
                      - type: number
                        minimum: 0
                        maximum: 1
                      - type: string
                        const: not-visible
                required:
                  - priorityId
                  - budgetShare
                  - headcountShare
                additionalProperties: false
              maxItems: 200
            betHygiene:
              type: array
              items:
                type: object
                properties:
                  betId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  missing:
                    type: array
                    items:
                      type: string
                      enum:
                        - leadingIndicator
                        - killCriterion
                        - reviewDate
                        - owner
                    maxItems: 4
                required:
                  - betId
                  - missing
                additionalProperties: false
              maxItems: 20
            limitations:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: string
                  const: synthetic-input-only
                - type: string
                  const: allocation-comparison-requires-two-visible-dimensions
          required:
            - ok
            - status
            - sensitivity
            - source
            - allocations
            - horizon
            - kernel
            - statedVsRevealed
            - undeclaredAllocation
            - betHygiene
            - limitations
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              const: STRATEGY_INPUT_INVALID
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S195 provisional strategy review candidate

Call review(input) in scripts/review.cjs with scoped synthetic strategy and optional budget and headcount material.

Preserve exact source coordinates, classify explicit tradeoffs, compare stated allocation bounds only with two visible dimensions and list missing bet fields.

Draft only. Do not rank options, recommend a strategy, or make a decision.
