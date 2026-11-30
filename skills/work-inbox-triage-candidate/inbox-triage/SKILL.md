---
name: inbox-triage
version: 0.1.0
capability_id: WX-WORK-S150
metadata:
  work:
    stableId: S150
    evalSuiteId: S150
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S150-inbox-triage.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: customer-support/skills/ticket-triage/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: n8n-io/n8n
        path: packages/nodes-base/nodes/CompareDatasets/CompareDatasets.node.ts
        commit: 3b62dc8dfa815c2bc1ee9f20d5ac6a2e565f7d43
        license: Sustainable Use License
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
            inboxRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: triage-declared-team-inbox
          required:
            - projectId
            - inboxRef
            - intent
          additionalProperties: false
        asOf:
          type: string
          format: date-time
        reviewHorizonHours:
          type: integer
          minimum: 1
          maximum: 168
        items:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              threadId:
                type: string
                minLength: 1
                maxLength: 100
              receivedAt:
                type: string
                format: date-time
              state:
                type: string
                enum:
                  - action-requested
                  - waiting-for-input
                  - reference-only
                  - unclear
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              blockingRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              deadline:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: known
                      at:
                        type: string
                        format: date-time
                    required:
                      - kind
                      - at
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: none-declared
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: unknown
                    required:
                      - kind
                    additionalProperties: false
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
            required:
              - itemId
              - threadId
              - receivedAt
              - state
              - ownerRef
              - blockingRef
              - deadline
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 80
      required:
        - syntheticOnly
        - scope
        - asOf
        - reviewHorizonHours
        - items
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 160
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            inboxRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: triage-declared-team-inbox
          required:
            - projectId
            - inboxRef
            - intent
          additionalProperties: false
        asOf:
          type: string
          format: date-time
        reviewHorizonHours:
          type: integer
          minimum: 1
          maximum: 168
        items:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              threadId:
                type: string
                minLength: 1
                maxLength: 100
              receivedAt:
                type: string
                format: date-time
              state:
                type: string
                enum:
                  - action-requested
                  - waiting-for-input
                  - reference-only
                  - unclear
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              blockingRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              deadline:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: known
                      at:
                        type: string
                        format: date-time
                    required:
                      - kind
                      - at
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: none-declared
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: unknown
                    required:
                      - kind
                    additionalProperties: false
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
              queue:
                type: string
                enum:
                  - deadline-review
                  - needs-clarification
                  - action-review
                  - waiting-review
                  - reference-review
              deadlineState:
                type: string
                enum:
                  - overdue
                  - within-review-horizon
                  - future
                  - none-declared
                  - unknown
              issues:
                type: array
                items:
                  type: string
                  enum:
                    - owner-unknown
                    - deadline-unknown
                    - state-unclear
                    - blocking-reference-unknown
                    - reference-deadline-conflict
                maxItems: 5
            required:
              - itemId
              - threadId
              - receivedAt
              - state
              - ownerRef
              - blockingRef
              - deadline
              - source
              - queue
              - deadlineState
              - issues
            additionalProperties: false
          minItems: 1
          maxItems: 80
        validation:
          type: string
          const: compared-declared-thread-state-and-deadline
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-thread-metadata-only
        recommendation:
          type: string
          const: review-queues-and-resolve-unknowns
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
        - scope
        - asOf
        - reviewHorizonHours
        - items
        - validation
        - assumptions
        - recommendation
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S150 synthetic inbox triage

Validate synthetic thread metadata and call triageInbox(input) in scripts/triage.cjs.

Preserve the distinction between known due dates, no declared dates and unknown status.

Return only a review draft. Do not read mail, send communications, archive threads or assign owners.
