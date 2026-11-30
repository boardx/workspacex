---
name: matter-management
version: 0.1.0
capability_id: WX-WORK-S113
metadata:
  work:
    stableId: S113
    evalSuiteId: S113
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S113-matter-management.md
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
          const: review-supplied-matter-timeline
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            matterId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - matterId
            - jurisdiction
          additionalProperties: false
        history:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            matterId:
              type: string
              minLength: 1
              maxLength: 80
            reportedStage:
              anyOf:
                - type: string
                  enum:
                    - intake
                    - review
                    - awaiting-decision
                    - closed
                - type: "null"
            events:
              type: array
              items:
                type: object
                properties:
                  from:
                    type: string
                    enum:
                      - intake
                      - review
                      - awaiting-decision
                      - closed
                  to:
                    type: string
                    enum:
                      - intake
                      - review
                      - awaiting-decision
                      - closed
                  sequence:
                    type: integer
                    exclusiveMinimum: 0
                    maximum: 1000
                  occurredOn:
                    type: string
                    format: date
                  source:
                    type: object
                    properties:
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - versionId
                      - sha256
                    additionalProperties: false
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - from
                  - to
                  - sequence
                  - occurredOn
                  - source
                  - anchor
                additionalProperties: false
              maxItems: 50
          required:
            - source
            - matterId
            - reportedStage
            - events
          additionalProperties: false
        checklist:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            initialStage:
              type: string
              enum:
                - intake
                - review
                - awaiting-decision
                - closed
            allowedTransitions:
              type: array
              items:
                type: object
                properties:
                  from:
                    type: string
                    enum:
                      - intake
                      - review
                      - awaiting-decision
                      - closed
                  to:
                    type: string
                    enum:
                      - intake
                      - review
                      - awaiting-decision
                      - closed
                required:
                  - from
                  - to
                additionalProperties: false
              minItems: 1
              maxItems: 12
          required:
            - source
            - jurisdiction
            - initialStage
            - allowedTransitions
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - history
        - checklist
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            matterId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - matterId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        evidence:
          type: object
          properties:
            history:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            checklist:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - history
            - checklist
          additionalProperties: false
        timeline:
          type: array
          items:
            type: object
            properties:
              event:
                type: object
                properties:
                  from:
                    type: string
                    enum:
                      - intake
                      - review
                      - awaiting-decision
                      - closed
                  to:
                    type: string
                    enum:
                      - intake
                      - review
                      - awaiting-decision
                      - closed
                  sequence:
                    type: integer
                    exclusiveMinimum: 0
                    maximum: 1000
                  occurredOn:
                    type: string
                    format: date
                  source:
                    type: object
                    properties:
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - versionId
                      - sha256
                    additionalProperties: false
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - from
                  - to
                  - sequence
                  - occurredOn
                  - source
                  - anchor
                additionalProperties: false
              status:
                type: string
                enum:
                  - sequence-gap
                  - stage-discontinuity
                  - date-regression
                  - transition-not-listed
                  - consistent
                  - unverified-after-gap
            required:
              - event
              - status
            additionalProperties: false
          maxItems: 50
        stageCheck:
          type: object
          properties:
            reportedStage:
              anyOf:
                - type: string
                  enum:
                    - intake
                    - review
                    - awaiting-decision
                    - closed
                - type: "null"
            evidencedThroughStage:
              anyOf:
                - type: string
                  enum:
                    - intake
                    - review
                    - awaiting-decision
                    - closed
                - type: "null"
            reproducedStage:
              anyOf:
                - type: string
                  enum:
                    - intake
                    - review
                    - awaiting-decision
                    - closed
                - type: "null"
            status:
              type: string
              enum:
                - matches
                - disagrees
                - missing-report
                - incomplete-history
                - blocked-overlay
          required:
            - reportedStage
            - evidencedThroughStage
            - reproducedStage
            - status
          additionalProperties: false
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-history-review-only
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - reconcile-event-history
              - confirm-reported-stage
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            completeHistory:
              type: boolean
          required:
            - overlayMatches
            - completeHistory
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - timeline
        - stageCheck
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S113 synthetic matter timeline review

Call reviewTimeline(input) in scripts/review.cjs with a fixed synthetic event history and jurisdiction checklist.

Check explicit sequence, chronological order and allowed transitions. Stop inferring state after the first unresolved event.

Return a review-only draft. Do not create, reopen, close, route or schedule any matter.
