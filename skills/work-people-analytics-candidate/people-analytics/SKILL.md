---
name: people-analytics
version: 0.1.0
capability_id: WX-WORK-S136
metadata:
  work:
    stableId: S136
    evalSuiteId: S136
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S136-people-analytics.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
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
        syntheticOnly:
          type: boolean
          const: true
        intent:
          type: string
          const: compare-aggregate-coverage
        scope:
          type: object
          properties:
            projectId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            periodId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            jurisdiction:
              type: string
              enum:
                - US
                - CN
          required:
            - projectId
            - periodId
            - jurisdiction
          additionalProperties: false
        snapshot:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            periodId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            measures:
              type: array
              items:
                type: object
                properties:
                  metric:
                    type: string
                    enum:
                      - training-participation
                      - survey-response
                      - onboarding-completion
                  eligible:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000
                      - type: "null"
                  observed:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000
                      - type: "null"
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - metric
                  - eligible
                  - observed
                  - anchor
                additionalProperties: false
              maxItems: 3
          required:
            - source
            - periodId
            - measures
          additionalProperties: false
        policy:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            jurisdiction:
              type: string
              enum:
                - US
                - CN
            minimumCohort:
              type: integer
              minimum: 10
              maximum: 1000000
            definitions:
              type: array
              items:
                type: object
                properties:
                  metric:
                    type: string
                    enum:
                      - training-participation
                      - survey-response
                      - onboarding-completion
                  targetBasisPoints:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - metric
                  - targetBasisPoints
                  - anchor
                additionalProperties: false
              minItems: 1
              maxItems: 3
          required:
            - source
            - jurisdiction
            - minimumCohort
            - definitions
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - snapshot
        - policy
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          enum:
            - pending-aggregate-review
            - blocked-overlay
        scope:
          type: object
          properties:
            projectId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            periodId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            jurisdiction:
              type: string
              enum:
                - US
                - CN
          required:
            - projectId
            - periodId
            - jurisdiction
          additionalProperties: false
        evidence:
          type: object
          properties:
            snapshot:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            policy:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - snapshot
            - policy
          additionalProperties: false
        rates:
          type: array
          items:
            type: object
            properties:
              metric:
                type: string
                enum:
                  - training-participation
                  - survey-response
                  - onboarding-completion
              status:
                type: string
                enum:
                  - at-or-above-target
                  - below-target
                  - missing-measure
                  - incomplete-counts
                  - suppressed-cohort
                  - inconsistent-counts
              rateBasisPoints:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 10000
                  - type: "null"
              sourceAnchor:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                  - type: "null"
              policyAnchor:
                type: string
                pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            required:
              - metric
              - status
              - rateBasisPoints
              - sourceAnchor
              - policyAnchor
            additionalProperties: false
          maxItems: 3
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-aggregate-counts-only
        unknowns:
          type: array
          items:
            type: string
            enum:
              - training-participation
              - survey-response
              - onboarding-completion
          maxItems: 3
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - training-participation
              - survey-response
              - onboarding-completion
          maxItems: 3
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-policy
              - check-missing-or-inconsistent-counts
              - review-low-aggregate-coverage
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allRatesAvailable:
              type: boolean
          required:
            - overlayMatches
            - allRatesAvailable
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - evidence
        - rates
        - assumptions
        - unknowns
        - riskFlags
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S136 synthetic aggregate participation coverage

Call calculate(input) in scripts/calculate.cjs with only synthetic aggregate counts and matching metric definitions.

Suppress cohorts below the specified minimum; distinguish missing values from observed zero.

Return aggregate review notes. Do not evaluate, rank, or recommend personnel.
