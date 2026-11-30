---
name: work-item-management
version: 1.1.0
capability_id: WX-WORK-S142
metadata:
  work:
    stableId: S142
    evalSuiteId: S142
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S142-work-item-management.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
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
        syntheticOnly:
          type: boolean
          const: true
        projectId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        reviewContextId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        declaredMemberIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          maxItems: 100
        candidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              title:
                type: string
                maxLength: 80
              ownerHint:
                anyOf:
                  - type: object
                    properties:
                      principalId:
                        type: string
                        minLength: 1
                        maxLength: 120
                        pattern: \S
                      side:
                        type: string
                        enum:
                          - us
                          - them
                          - unknown
                    additionalProperties: false
                  - type: "null"
              sourceRefs:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      type: string
                      enum:
                        - s017-task
                        - s154-step
                        - s141-request
                        - s068-backlog
                        - chat-turn
                    id:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                  required:
                    - kind
                    - id
                  additionalProperties: false
                minItems: 1
                maxItems: 50
              dueAsStated:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 160
                  - type: "null"
            required:
              - candidateId
              - title
              - ownerHint
              - sourceRefs
              - dueAsStated
            additionalProperties: false
          maxItems: 100
        existingItems:
          type: array
          items:
            type: object
            properties:
              taskId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              projectId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              title:
                type: string
                minLength: 1
                maxLength: 120
              ownerUserId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              status:
                type: string
                enum:
                  - inbox
                  - todo
                  - in_progress
                  - review
                  - done
              originRefs:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                maxItems: 50
            required:
              - taskId
              - projectId
              - title
              - ownerUserId
              - status
              - originRefs
            additionalProperties: false
          maxItems: 100
        anchorAt:
          type: string
          format: date-time
        timeZone:
          type: string
          enum:
            - Asia/Shanghai
            - America/New_York
        workCalendar:
          type: object
          properties:
            ref:
              type: string
              minLength: 1
              maxLength: 120
              pattern: \S
            entries:
              type: array
              items:
                type: object
                properties:
                  date:
                    type: string
                    pattern: ^20\d{2}-\d{2}-\d{2}$
                  working:
                    type: boolean
                required:
                  - date
                  - working
                additionalProperties: false
              minItems: 1
              maxItems: 90
          required:
            - ref
            - entries
          additionalProperties: false
      required:
        - syntheticOnly
        - projectId
        - reviewContextId
        - locale
        - declaredMemberIds
        - candidates
        - existingItems
        - anchorAt
        - timeZone
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        projectId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        changeSetId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        mode:
          type: string
          const: materialize-review
        effectState:
          type: string
          const: proposed-not-applied
        proposals:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  candidateId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  proposalId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  sourceRefs:
                    type: array
                    items:
                      type: object
                      properties:
                        kind:
                          type: string
                          enum:
                            - s017-task
                            - s154-step
                            - s141-request
                            - s068-backlog
                            - chat-turn
                        id:
                          type: string
                          minLength: 1
                          maxLength: 120
                          pattern: \S
                      required:
                        - kind
                        - id
                      additionalProperties: false
                    minItems: 1
                    maxItems: 50
                  kind:
                    type: string
                    const: noop-duplicate
                  taskId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  matchBasis:
                    type: string
                    const: origin-ref
                required:
                  - candidateId
                  - proposalId
                  - sourceRefs
                  - kind
                  - taskId
                  - matchBasis
                additionalProperties: false
              - type: object
                properties:
                  candidateId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  proposalId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  sourceRefs:
                    type: array
                    items:
                      type: object
                      properties:
                        kind:
                          type: string
                          enum:
                            - s017-task
                            - s154-step
                            - s141-request
                            - s068-backlog
                            - chat-turn
                        id:
                          type: string
                          minLength: 1
                          maxLength: 120
                          pattern: \S
                      required:
                        - kind
                        - id
                      additionalProperties: false
                    minItems: 1
                    maxItems: 50
                  kind:
                    type: string
                    const: merge-suggestion
                  taskId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  matchBasis:
                    type: string
                    const: title-similarity
                  similarity:
                    type: number
                    minimum: 0.6
                    maximum: 1
                required:
                  - candidateId
                  - proposalId
                  - sourceRefs
                  - kind
                  - taskId
                  - matchBasis
                  - similarity
                additionalProperties: false
              - type: object
                properties:
                  candidateId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  proposalId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  sourceRefs:
                    type: array
                    items:
                      type: object
                      properties:
                        kind:
                          type: string
                          enum:
                            - s017-task
                            - s154-step
                            - s141-request
                            - s068-backlog
                            - chat-turn
                        id:
                          type: string
                          minLength: 1
                          maxLength: 120
                          pattern: \S
                      required:
                        - kind
                        - id
                      additionalProperties: false
                    minItems: 1
                    maxItems: 50
                  kind:
                    type: string
                    const: draft-create
                  title:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  ownerUserId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  targetStatus:
                    type: string
                    const: todo
                  possibleDuplicateOf:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                    maxItems: 100
                  dueAt:
                    anyOf:
                      - type: string
                        format: date-time
                      - type: "null"
                  dueDerivation:
                    type: object
                    properties:
                      stated:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 160
                          - type: "null"
                      kind:
                        type: string
                        enum:
                          - none
                          - absolute
                          - relative-resolved
                          - unresolvable
                      calendar:
                        type: string
                        minLength: 1
                        maxLength: 120
                        pattern: \S
                    required:
                      - stated
                      - kind
                    additionalProperties: false
                required:
                  - candidateId
                  - proposalId
                  - sourceRefs
                  - kind
                  - title
                  - ownerUserId
                  - targetStatus
                  - possibleDuplicateOf
                  - dueAt
                  - dueDerivation
                additionalProperties: false
          maxItems: 100
        needsTitle:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          maxItems: 100
        needsOwner:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              reason:
                type: string
                enum:
                  - external-party
                  - agent-as-owner
                  - not-in-org
                  - missing
            required:
              - candidateId
              - reason
            additionalProperties: false
          maxItems: 100
        humanReviewRequired:
          type: boolean
          const: true
        deadlineQuestions:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              code:
                type: string
                enum:
                  - S142_CALENDAR_MISSING
                  - S142_CALENDAR_INCOMPLETE
                  - S142_DEADLINE_UNRESOLVED
              stated:
                type: string
            required:
              - candidateId
              - code
              - stated
            additionalProperties: false
          maxItems: 100
      required:
        - projectId
        - changeSetId
        - mode
        - effectState
        - proposals
        - needsTitle
        - needsOwner
        - humanReviewRequired
        - deadlineQuestions
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S142 synthetic work item proposal and duplicate review

Validate the structured synthetic fixture and call propose(input) in scripts/propose.cjs.

Retain the raw deadline. Resolve only explicit zh-CN Shanghai day expressions or fixture-backed Chinese working days; leave unsupported dates unresolvable. Preserve no-op duplicates and review-only proposals.

Fixture owners are declared for test use. This package does not read the board, resolve real membership, apply changes or approve anything.
