---
name: metric-definition
version: 0.1.0
capability_id: WX-WORK-S166
metadata:
  work:
    stableId: S166
    evalSuiteId: S166
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S166-metric-definition.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: data/skills/build-dashboard/SKILL.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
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
        intent:
          type: string
          minLength: 1
          maxLength: 300
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            population:
              type: string
              minLength: 1
              maxLength: 300
          required:
            - projectId
            - population
          additionalProperties: false
        coordinate:
          type: object
          properties:
            metricId:
              type: string
              minLength: 1
              maxLength: 100
            version:
              type: string
              pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
          required:
            - metricId
            - version
          additionalProperties: false
        evidence:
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
        fields:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                minLength: 1
                maxLength: 100
              kind:
                type: string
                enum:
                  - identifier
                  - integer
              unit:
                type: string
                minLength: 1
                maxLength: 100
            required:
              - key
              - kind
            additionalProperties: false
          minItems: 1
          maxItems: 50
        calculation:
          anyOf:
            - type: object
              properties:
                kind:
                  type: string
                  const: distinct-count
                key:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - kind
                - key
              additionalProperties: false
            - type: object
              properties:
                kind:
                  type: string
                  const: sum
                field:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - kind
                - field
              additionalProperties: false
            - type: object
              properties:
                kind:
                  type: string
                  const: ratio
                numerator:
                  type: string
                  minLength: 1
                  maxLength: 100
                denominator:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - kind
                - numerator
                - denominator
              additionalProperties: false
        window:
          type: string
          enum:
            - utc-day
            - iso-week-utc
        ownerRef:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 100
            - type: "null"
      required:
        - syntheticOnly
        - intent
        - scope
        - coordinate
        - evidence
        - fields
        - calculation
        - window
        - ownerRef
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 300
        status:
          type: string
          enum:
            - pending-review
            - needs-input
        definition:
          type: object
          properties:
            scope:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                population:
                  type: string
                  minLength: 1
                  maxLength: 300
              required:
                - projectId
                - population
              additionalProperties: false
            coordinate:
              type: object
              properties:
                metricId:
                  type: string
                  minLength: 1
                  maxLength: 100
                version:
                  type: string
                  pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
              required:
                - metricId
                - version
              additionalProperties: false
            evidence:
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
            calculation:
              anyOf:
                - type: object
                  properties:
                    kind:
                      type: string
                      const: distinct-count
                    key:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - kind
                    - key
                  additionalProperties: false
                - type: object
                  properties:
                    kind:
                      type: string
                      const: sum
                    field:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - kind
                    - field
                  additionalProperties: false
                - type: object
                  properties:
                    kind:
                      type: string
                      const: ratio
                    numerator:
                      type: string
                      minLength: 1
                      maxLength: 100
                    denominator:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - kind
                    - numerator
                    - denominator
                  additionalProperties: false
            window:
              type: string
              enum:
                - utc-day
                - iso-week-utc
            outputUnit:
              anyOf:
                - type: string
                  minLength: 1
                  maxLength: 100
                - type: "null"
            nullPolicy:
              type: string
              const: unknown
            zeroDenominatorPolicy:
              type: string
              const: unknown
            ownerRef:
              anyOf:
                - type: string
                  minLength: 1
                  maxLength: 100
                - type: "null"
          required:
            - scope
            - coordinate
            - evidence
            - calculation
            - window
            - outputUnit
            - nullPolicy
            - zeroDenominatorPolicy
            - ownerRef
          additionalProperties: false
        unknowns:
          type: array
          items:
            type: string
            enum:
              - owner-unconfirmed
              - source-field-missing
              - source-unit-missing
          maxItems: 3
        validation:
          type: string
          enum:
            - declared-fields-compatible
            - declared-fields-incomplete
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-source-declarations
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - confirm-missing-inputs
              - review-draft-definition
          minItems: 1
          maxItems: 1
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: source-authority-unverified
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - status
        - definition
        - unknowns
        - validation
        - assumptions
        - recommendedActions
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S166 Metric Definition

Use the structured synthetic fixture and call defineMetric(input) in scripts/define.cjs.

Report explicit gaps and the fixed null and zero-denominator policy. The result is a draft for human review.

Do not compute observations, activate monitoring, or write an authoritative metric definition.
