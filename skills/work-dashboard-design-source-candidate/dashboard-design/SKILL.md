---
name: dashboard-design
version: 0.2.0
capability_id: WX-WORK-S163
metadata:
  work:
    stableId: S163
    evalSuiteId: S163
    domain: Data
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S163-dashboard-design.md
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
          minLength: 1
          maxLength: 200
        scope:
          type: string
          const: project
        widgets:
          type: array
          items:
            type: object
            properties:
              widgetId:
                type: string
                minLength: 1
                maxLength: 100
              title:
                type: string
                minLength: 1
                maxLength: 120
              view:
                type: string
                enum:
                  - trend
                  - snapshot
              displayGrain:
                type: string
                enum:
                  - day
                  - week
                  - month
              expectedUnit:
                type: string
                minLength: 1
                maxLength: 100
              metric:
                anyOf:
                  - type: object
                    properties:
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
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      unit:
                        type: string
                        minLength: 1
                        maxLength: 100
                      grain:
                        type: string
                        enum:
                          - day
                          - week
                          - month
                    required:
                      - coordinate
                      - versionId
                      - sha256
                      - unit
                      - grain
                    additionalProperties: false
                  - type: "null"
              maxAgeMinutes:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 43200
                  - type: "null"
              metricReceipt:
                anyOf:
                  - type: object
                    properties:
                      trialRunId:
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
                      status:
                        type: string
                        enum:
                          - pending-review
                          - needs-input
                      requiresReview:
                        type: boolean
                        const: true
                    required:
                      - trialRunId
                      - versionId
                      - sha256
                      - evidence
                      - status
                      - requiresReview
                    additionalProperties: false
                  - type: "null"
            required:
              - widgetId
              - title
              - view
              - displayGrain
              - expectedUnit
              - metric
              - maxAgeMinutes
              - metricReceipt
            additionalProperties: false
          minItems: 1
          maxItems: 12
        projectId:
          type: string
          minLength: 1
          maxLength: 100
      required:
        - syntheticOnly
        - intent
        - scope
        - widgets
        - projectId
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: dashboard-design-draft
        intent:
          type: string
          minLength: 1
          maxLength: 200
        reviewStatus:
          type: string
          enum:
            - ready-for-review
            - needs-resolution
        requiresHumanReview:
          type: boolean
          const: true
        widgets:
          type: array
          items:
            type: object
            properties:
              widgetId:
                type: string
                minLength: 1
                maxLength: 100
              title:
                type: string
                minLength: 1
                maxLength: 120
              view:
                type: string
                enum:
                  - trend
                  - snapshot
              displayGrain:
                type: string
                enum:
                  - day
                  - week
                  - month
              expectedUnit:
                type: string
                minLength: 1
                maxLength: 100
              metric:
                anyOf:
                  - type: object
                    properties:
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
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      unit:
                        type: string
                        minLength: 1
                        maxLength: 100
                      grain:
                        type: string
                        enum:
                          - day
                          - week
                          - month
                    required:
                      - coordinate
                      - versionId
                      - sha256
                      - unit
                      - grain
                    additionalProperties: false
                  - type: "null"
              maxAgeMinutes:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 43200
                  - type: "null"
              metricReceipt:
                anyOf:
                  - type: object
                    properties:
                      trialRunId:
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
                      status:
                        type: string
                        enum:
                          - pending-review
                          - needs-input
                      requiresReview:
                        type: boolean
                        const: true
                    required:
                      - trialRunId
                      - versionId
                      - sha256
                      - evidence
                      - status
                      - requiresReview
                    additionalProperties: false
                  - type: "null"
              requiredAccess:
                type: string
                const: project-read
              blockers:
                type: array
                items:
                  anyOf:
                    - type: string
                      enum:
                        - missing-metric-definition
                        - grain-mismatch
                        - unit-mismatch
                        - missing-freshness-policy
                        - mixed-metric-versions
                    - type: string
                      const: metric-draft-needs-input
                maxItems: 6
            required:
              - widgetId
              - title
              - view
              - displayGrain
              - expectedUnit
              - metric
              - maxAgeMinutes
              - metricReceipt
              - requiredAccess
              - blockers
            additionalProperties: false
          minItems: 1
          maxItems: 12
        projectId:
          type: string
          minLength: 1
          maxLength: 100
      required:
        - scope
        - intent
        - reviewStatus
        - requiresHumanReview
        - widgets
        - projectId
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S163 project dashboard design draft

The trial worker resolves exact authorized S166 drafts and passes a synthetic project plan to scripts/plan.cjs.

Keep exact metric refs, presentation requirements, and explicit blockers for human review.
