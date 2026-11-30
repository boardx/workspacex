---
name: task-extraction
version: 3.0.0
capability_id: WX-WORK-S017
metadata:
  work:
    stableId: S017
    evalSuiteId: S017
    domain: Shared
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S017-task-extraction.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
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
        meetingReceipt:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            expectedSha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - expectedSha256
          additionalProperties: false
        notes:
          type: object
          properties:
            scope:
              type: string
              const: annotated-notes-only
            materialKind:
              type: string
              const: notes
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 80
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - projectId
                - artifactId
              additionalProperties: false
            decisions:
              type: array
              items:
                type: object
                properties:
                  decisionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  statement:
                    type: string
                  decisionState:
                    type: string
                    enum:
                      - recorded-in-notes
                      - proposed
                      - conditional
                  condition:
                    type: string
                  evidence:
                    type: array
                    items:
                      type: object
                      properties:
                        kind:
                          type: string
                          const: notes-line
                        id:
                          type: string
                          minLength: 1
                          maxLength: 80
                        quote:
                          type: string
                          minLength: 1
                          maxLength: 500
                      required:
                        - kind
                        - id
                        - quote
                      additionalProperties: false
                    minItems: 1
                    maxItems: 1
                  supersedes:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - decisionId
                  - statement
                  - decisionState
                  - evidence
                additionalProperties: false
            commitmentCandidates:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  relatedDecisionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  utterance:
                    type: string
                  dueAsStated:
                    type: "null"
                  requiresConfirmation:
                    type: boolean
                    const: true
                  side:
                    type: string
                    const: unknown
                  evidence:
                    type: array
                    items:
                      type: object
                      properties:
                        kind:
                          type: string
                          const: notes-line
                        id:
                          type: string
                          minLength: 1
                          maxLength: 80
                        quote:
                          type: string
                          minLength: 1
                          maxLength: 500
                      required:
                        - kind
                        - id
                        - quote
                      additionalProperties: false
                    minItems: 1
                    maxItems: 1
                required:
                  - candidateId
                  - relatedDecisionId
                  - utterance
                  - dueAsStated
                  - requiresConfirmation
                  - side
                  - evidence
                additionalProperties: false
            unresolvedItems:
              type: array
              items:
                type: object
                properties:
                  reason:
                    type: string
                    const: unclassified-notes-line
                  evidence:
                    type: object
                    properties:
                      kind:
                        type: string
                        const: notes-line
                      id:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 500
                    required:
                      - kind
                      - id
                      - quote
                    additionalProperties: false
                required:
                  - reason
                  - evidence
                additionalProperties: false
            deliveryState:
              type: string
              const: draft-not-sent
            distributionHint:
              type: string
              const: author-only
          required:
            - scope
            - materialKind
            - source
            - decisions
            - commitmentCandidates
            - unresolvedItems
            - deliveryState
            - distributionHint
          additionalProperties: false
      required:
        - meetingReceipt
        - notes
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: decision-gates-only
        status:
          type: string
          const: pending-human-review
        source:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            artifactId:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - versionId
            - sha256
            - projectId
            - artifactId
          additionalProperties: false
        meetingReceipt:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            expectedSha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - expectedSha256
          additionalProperties: false
        candidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 80
              evidenceId:
                type: string
                minLength: 1
                maxLength: 80
              deliverable:
                type: string
                minLength: 1
                maxLength: 500
              relatedDecisionId:
                type: string
                minLength: 1
                maxLength: 80
              dueAsStated:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 500
                  - type: "null"
              decisionGate:
                type: string
                enum:
                  - clear
                  - not-linked
                  - awaiting-condition
                  - awaiting-decision
              requiresConfirmation:
                type: boolean
                const: true
              precondition:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 500
                  - type: "null"
              reviveWhen:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 500
                  - type: "null"
              evidence:
                type: object
                properties:
                  kind:
                    type: string
                    const: notes-line
                  id:
                    type: string
                    minLength: 1
                    maxLength: 80
                  quote:
                    type: string
                    minLength: 1
                    maxLength: 500
                required:
                  - kind
                  - id
                  - quote
                additionalProperties: false
            required:
              - candidateId
              - evidenceId
              - deliverable
              - dueAsStated
              - decisionGate
              - requiresConfirmation
              - precondition
              - reviveWhen
              - evidence
            additionalProperties: false
        excluded:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 80
              evidenceId:
                type: string
                minLength: 1
                maxLength: 80
              reason:
                type: string
                enum:
                  - decision-superseded
                  - decision-rejected
              supersededBy:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: "null"
              evidence:
                type: object
                properties:
                  kind:
                    type: string
                    const: notes-line
                  id:
                    type: string
                    minLength: 1
                    maxLength: 80
                  quote:
                    type: string
                    minLength: 1
                    maxLength: 500
                required:
                  - kind
                  - id
                  - quote
                additionalProperties: false
            required:
              - candidateId
              - evidenceId
              - reason
              - supersededBy
              - evidence
            additionalProperties: false
      required:
        - scope
        - status
        - source
        - meetingReceipt
        - candidates
        - excluded
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S017 notes commitment handoff

Call prepare(input) in scripts/gate.cjs using the worker-bound S006 notes draft and receipt.

Exclude superseded commitments and retain the original notes lines. All surviving commitments require human review.
