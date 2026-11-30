---
name: recruiting-pipeline
version: 0.1.0
capability_id: WX-WORK-S131
metadata:
  work:
    stableId: S131
    evalSuiteId: S131
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S131-recruiting-pipeline.md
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
          const: inspect-aggregate-pipeline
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
            stages:
              type: array
              items:
                type: object
                properties:
                  stage:
                    type: string
                    enum:
                      - intake
                      - screening
                      - interview
                      - offer
                  opened:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  entered:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  exited:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  closed:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  medianCompletedDays:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 365
                      - type: "null"
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - stage
                  - opened
                  - entered
                  - exited
                  - closed
                  - medianCompletedDays
                  - anchor
                additionalProperties: false
              maxItems: 4
          required:
            - source
            - periodId
            - stages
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
            targets:
              type: array
              items:
                type: object
                properties:
                  stage:
                    type: string
                    enum:
                      - intake
                      - screening
                      - interview
                      - offer
                  maxMedianCompletedDays:
                    type: integer
                    minimum: 0
                    maximum: 365
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - stage
                  - maxMedianCompletedDays
                  - anchor
                additionalProperties: false
              minItems: 1
              maxItems: 4
          required:
            - source
            - jurisdiction
            - targets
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
            - pending-operations-review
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
        stages:
          type: array
          items:
            type: object
            properties:
              stage:
                type: string
                enum:
                  - intake
                  - screening
                  - interview
                  - offer
              policyAnchor:
                type: string
                pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
              snapshotAnchor:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                  - type: "null"
              observedMedianDays:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 365
                  - type: "null"
              closingBacklog:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 10000
                  - type: "null"
              status:
                type: string
                enum:
                  - within-supplied-target
                  - above-supplied-target
                  - missing-stage
                  - timing-unknown
                  - unbalanced-counts
            required:
              - stage
              - policyAnchor
              - snapshotAnchor
              - observedMedianDays
              - closingBacklog
              - status
            additionalProperties: false
          maxItems: 4
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: aggregate-synthetic-cohort-only
        unknowns:
          type: array
          items:
            type: string
            enum:
              - intake
              - screening
              - interview
              - offer
          maxItems: 4
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - intake
              - screening
              - interview
              - offer
          maxItems: 4
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-policy
              - verify-stage-totals
              - collect-missing-timing
              - review-stage-capacity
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
        - stages
        - assumptions
        - unknowns
        - riskFlags
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S131 synthetic aggregate recruiting pipeline review

Call inspect(input) in scripts/inspect.cjs with synthetic aggregate stage counts and supplied operational targets.

Reconcile opening plus entries against exits plus closing and only compare median timing for recorded completions.

Return operations-only findings. Do not evaluate or select individuals.
