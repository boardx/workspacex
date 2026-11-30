---
name: ai-adoption-enablement
version: 0.1.0
capability_id: WX-WORK-S140
metadata:
  work:
    stableId: S140
    evalSuiteId: S140
    domain: People & HR
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S140-ai-adoption-enablement.md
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
          const: facilitated-training
        minutesAvailable:
          type: integer
          minimum: 1
          maximum: 240
        modules:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              minutes:
                type: integer
                minimum: 1
                maximum: 120
              topic:
                type: string
                enum:
                  - permitted-use
                  - privacy
                  - review-and-escalation
                  - safe-practice
                  - assessment
              guideRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - minutes
              - topic
              - guideRef
            additionalProperties: false
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - minutesAvailable
        - modules
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: facilitated-training-draft
        agenda:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              minutes:
                type: integer
                minimum: 1
                maximum: 120
              topic:
                type: string
                enum:
                  - permitted-use
                  - privacy
                  - review-and-escalation
                  - safe-practice
                  - assessment
              guideRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - minutes
              - topic
              - guideRef
            additionalProperties: false
          maxItems: 24
        durationMinutes:
          type: integer
          minimum: 0
          maximum: 2880
        overByMinutes:
          type: integer
          minimum: 0
          maximum: 2880
        uncoveredTopics:
          type: array
          items:
            type: string
            enum:
              - permitted-use
              - privacy
              - review-and-escalation
              - safe-practice
              - assessment
          maxItems: 4
        modulesMissingGuides:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 24
        status:
          type: string
          enum:
            - ready-for-facilitator-review
            - needs-revision
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - scope
        - agenda
        - durationMinutes
        - overByMinutes
        - uncoveredTopics
        - modulesMissingGuides
        - status
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S140 offline adoption training plan

Call plan(input) in scripts/plan.cjs to check the synthetic facilitator agenda.

Identify missing facilitator guides, required topics and scheduling overflow. Return only a proposed agenda for human review.
