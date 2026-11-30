---
name: engineering-effectiveness
version: 0.1.0
capability_id: WX-WORK-S186
metadata:
  work:
    stableId: S186
    evalSuiteId: S186
    domain: Engineering & IT
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S186-engineering-effectiveness.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/skills
        path: skills/skill-creator/SKILL.md
        commit: e4bb5d960d87126ff3b3a8af1a104b7db67560ba
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: wshobson/agents
        path: plugins/business-analytics/skills/kpi-dashboard-design/SKILL.md
        commit: c96b5f6552dba32e4492307493ee613581430715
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
            teamId:
              type: string
              minLength: 1
              maxLength: 100
            populationRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: compare-team-delivery-flow
          required:
            - projectId
            - teamId
            - populationRef
            - intent
          additionalProperties: false
        baseline:
          type: object
          properties:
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
            populationRef:
              type: string
              minLength: 1
              maxLength: 100
            window:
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
            coverage:
              type: string
              enum:
                - complete
                - partial
                - unknown
            deliveryItems:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  startedAt:
                    anyOf:
                      - type: string
                        format: date-time
                      - type: "null"
                  deliveredAt:
                    type: string
                    format: date-time
                required:
                  - itemId
                  - startedAt
                  - deliveredAt
                additionalProperties: false
              maxItems: 500
          required:
            - source
            - populationRef
            - window
            - coverage
            - deliveryItems
          additionalProperties: false
        current:
          type: object
          properties:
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
            populationRef:
              type: string
              minLength: 1
              maxLength: 100
            window:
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
            coverage:
              type: string
              enum:
                - complete
                - partial
                - unknown
            deliveryItems:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  startedAt:
                    anyOf:
                      - type: string
                        format: date-time
                      - type: "null"
                  deliveredAt:
                    type: string
                    format: date-time
                required:
                  - itemId
                  - startedAt
                  - deliveredAt
                additionalProperties: false
              maxItems: 500
          required:
            - source
            - populationRef
            - window
            - coverage
            - deliveryItems
          additionalProperties: false
      required:
        - syntheticOnly
        - scope
        - baseline
        - current
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 240
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            teamId:
              type: string
              minLength: 1
              maxLength: 100
            populationRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: compare-team-delivery-flow
          required:
            - projectId
            - teamId
            - populationRef
            - intent
          additionalProperties: false
        baseline:
          type: object
          properties:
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
            populationRef:
              type: string
              minLength: 1
              maxLength: 100
            window:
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
            coverage:
              type: string
              enum:
                - complete
                - partial
                - unknown
            observedDeliveries:
              type: integer
              minimum: 0
              maximum: 500
            deliveries:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 500
                - type: "null"
            timedDeliveries:
              type: integer
              minimum: 0
              maximum: 500
            missingStartTimes:
              type: integer
              minimum: 0
              maximum: 500
            medianCycleMs:
              anyOf:
                - type: number
                  minimum: 0
                - type: "null"
          required:
            - source
            - populationRef
            - window
            - coverage
            - observedDeliveries
            - deliveries
            - timedDeliveries
            - missingStartTimes
            - medianCycleMs
          additionalProperties: false
        current:
          type: object
          properties:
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
            populationRef:
              type: string
              minLength: 1
              maxLength: 100
            window:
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
            coverage:
              type: string
              enum:
                - complete
                - partial
                - unknown
            observedDeliveries:
              type: integer
              minimum: 0
              maximum: 500
            deliveries:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 500
                - type: "null"
            timedDeliveries:
              type: integer
              minimum: 0
              maximum: 500
            missingStartTimes:
              type: integer
              minimum: 0
              maximum: 500
            medianCycleMs:
              anyOf:
                - type: number
                  minimum: 0
                - type: "null"
          required:
            - source
            - populationRef
            - window
            - coverage
            - observedDeliveries
            - deliveries
            - timedDeliveries
            - missingStartTimes
            - medianCycleMs
          additionalProperties: false
        comparison:
          type: object
          properties:
            deliveryDelta:
              anyOf:
                - type: integer
                  minimum: -500
                  maximum: 500
                - type: "null"
            medianCycleDeltaMs:
              anyOf:
                - type: number
                - type: "null"
            status:
              type: string
              enum:
                - comparable
                - partial-comparison
                - not-comparable
          required:
            - deliveryDelta
            - medianCycleDeltaMs
            - status
          additionalProperties: false
        unknowns:
          type: array
          items:
            type: string
            enum:
              - delivery-coverage-not-established
              - cycle-time-not-established
          maxItems: 2
        validation:
          type: string
          const: equal-duration-declared-team-population
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: no-productivity-attribution
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-team-snapshots-only
        recommendation:
          type: string
          enum:
            - review-team-flow-metrics
            - resolve-source-gaps
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - baseline
        - current
        - comparison
        - unknowns
        - validation
        - riskFlags
        - assumptions
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S186 team delivery-flow comparison

Validate a bounded synthetic team fixture and call measureEngineeringEffectiveness(input) in scripts/measure.cjs.

Compare delivery count and median cycle time only for compatible windows with enough evidence.

Preserve unknowns and source references. Do not evaluate individuals or infer causality.
