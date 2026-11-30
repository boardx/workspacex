---
name: decision-logging
version: 1.0.1
capability_id: WX-WORK-S197
metadata:
  work:
    stableId: S197
    evalSuiteId: S197
    domain: Executive
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S197-decision-logging.md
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
        compatibility:
          type: string
          const: S197-synthetic-review-log-v1
        entries:
          type: array
          items:
            type: object
            properties:
              entryId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              status:
                type: string
                enum:
                  - active
                  - superseded
                  - reversed
              decidedAt:
                type: string
                format: date
              reviewTrigger:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: date
                      value:
                        type: string
                        format: date
                    required:
                      - kind
                      - value
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: event
                      value:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,120}$
                    required:
                      - kind
                      - value
                    additionalProperties: false
            required:
              - entryId
              - status
              - decidedAt
            additionalProperties: false
          maxItems: 200
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: review-due
        asOf:
          type: string
          format: date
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
        - entries
        - syntheticOnly
        - mode
        - asOf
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
            mode:
              type: string
              const: review-due
            scope:
              type: string
              const: synthetic-review-list
            asOf:
              type: string
              format: date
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
            effectState:
              type: string
              const: proposed-not-applied
            reviewDue:
              type: array
              items:
                type: object
                properties:
                  entryId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  dueBecause:
                    type: string
                    const: date-passed
                  since:
                    type: string
                    format: date
                required:
                  - entryId
                  - dueBecause
                  - since
                additionalProperties: false
              maxItems: 200
            notEvaluated:
              type: array
              items:
                type: object
                properties:
                  entryId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  reason:
                    type: string
                    enum:
                      - trigger-missing
                      - event-not-verified
                required:
                  - entryId
                  - reason
                additionalProperties: false
              maxItems: 200
          required:
            - ok
            - mode
            - scope
            - asOf
            - source
            - effectState
            - reviewDue
            - notEvaluated
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              const: DECISION_LOG_INPUT_INVALID
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S197 provisional decision log review candidate

Call review(input) in scripts/review.cjs with an exact synthetic decision log and server reference date.

Report only active date-triggered items at or before the reference date; record event and missing trigger gaps.

Read-only proposal. No new decisions, approvals, log updates, event inference or notifications.
