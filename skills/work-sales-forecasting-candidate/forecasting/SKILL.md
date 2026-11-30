---
name: forecasting
version: 1.1.0
capability_id: WX-WORK-S031
metadata:
  work:
    stableId: S031
    evalSuiteId: S031
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S031-forecasting.md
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
          const: estimate-weighted-pipeline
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
            currency:
              type: string
              enum:
                - USD
                - CNY
          required:
            - projectId
            - periodId
            - jurisdiction
            - currency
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
            opportunities:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                  stage:
                    type: string
                    enum:
                      - qualified
                      - proposal
                      - negotiation
                      - committed
                  currency:
                    anyOf:
                      - type: string
                        enum:
                          - USD
                          - CNY
                      - type: "null"
                  amountMinor:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000000
                      - type: "null"
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - opportunityId
                  - stage
                  - currency
                  - amountMinor
                  - anchor
                additionalProperties: false
              maxItems: 50
          required:
            - source
            - periodId
            - opportunities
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
            probabilities:
              type: array
              items:
                type: object
                properties:
                  stage:
                    type: string
                    enum:
                      - qualified
                      - proposal
                      - negotiation
                      - committed
                  probabilityBasisPoints:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - stage
                  - probabilityBasisPoints
                  - anchor
                additionalProperties: false
              minItems: 1
              maxItems: 4
          required:
            - source
            - jurisdiction
            - probabilities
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
            - pending-forecast-review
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
            currency:
              type: string
              enum:
                - USD
                - CNY
          required:
            - projectId
            - periodId
            - jurisdiction
            - currency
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
        artifact:
          type: object
          properties:
            rows:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                  sourceAnchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                  policyAnchor:
                    anyOf:
                      - type: string
                        pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                      - type: "null"
                  weightedMinor:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000000
                      - type: "null"
                  status:
                    type: string
                    enum:
                      - weighted
                      - amount-unknown
                      - currency-unknown
                      - currency-mismatch
                      - probability-unknown
                required:
                  - opportunityId
                  - sourceAnchor
                  - policyAnchor
                  - weightedMinor
                  - status
                additionalProperties: false
              maxItems: 50
            knownWeightedSubtotalMinor:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 50000000000
                - type: "null"
            pipelineEstimateMinor:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 50000000000
                - type: "null"
          required:
            - rows
            - knownWeightedSubtotalMinor
            - pipelineEstimateMinor
          additionalProperties: false
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-stage-weights-with-line-rounding
        unknowns:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
          maxItems: 50
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - incomplete-pipeline
              - mixed-currency
          maxItems: 2
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-policy
              - reconcile-unweighted-opportunities
              - review-weighted-estimate
          maxItems: 2
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            coverageComplete:
              type: boolean
          required:
            - overlayMatches
            - coverageComplete
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - evidence
        - artifact
        - assumptions
        - unknowns
        - riskFlags
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S031 synthetic weighted sales pipeline

Call estimate(input) in scripts/estimate.cjs with a synthetic sales snapshot and supplied stage probability policy.

Round each eligible line to minor currency units and withhold the pipeline total for unknowns or mixed currency.

Return a pending forecast estimate. No external action or definitive commercial decision.
