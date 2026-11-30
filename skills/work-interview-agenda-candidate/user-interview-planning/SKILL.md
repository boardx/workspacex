---
name: user-interview-planning
version: 2.0.0
capability_id: WX-WORK-S062
metadata:
  work:
    stableId: S062
    evalSuiteId: S062
    domain: Product & Design
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S062-user-interview-planning.md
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
        scope:
          type: string
          const: offline-interview-agenda
        minutesAvailable:
          type: integer
          minimum: 1
          maximum: 120
        consentBriefingMinutes:
          type: integer
          minimum: 0
          maximum: 30
        objectives:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          minItems: 1
          maxItems: 16
        questions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              objective:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              kind:
                type: string
                enum:
                  - open-ended
                  - leading
                  - confirmatory
              minutes:
                type: integer
                minimum: 1
                maximum: 30
            required:
              - id
              - objective
              - kind
              - minutes
            additionalProperties: false
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - minutesAvailable
        - consentBriefingMinutes
        - objectives
        - questions
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        openQuestionIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 24
        excludedQuestionIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 24
        objectivesWithoutOpenPrompt:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 16
        durationMinutes:
          type: integer
          minimum: 0
          maximum: 750
        overflowMinutes:
          type: integer
          minimum: 0
          maximum: 750
        status:
          type: string
          enum:
            - ready-for-facilitator-review
            - needs-revision
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - openQuestionIds
        - excludedQuestionIds
        - objectivesWithoutOpenPrompt
        - durationMinutes
        - overflowMinutes
        - status
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S062 offline interview agenda

Call plan(input) in scripts/plan.cjs to check synthetic interview meeting plans.

Retain coverage, time and consent-briefing gaps for human review.
