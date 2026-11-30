---
name: task-extraction
version: 2.0.0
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
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: meeting-commitments
        upstreamSchemaVersion:
          type: string
          const: S006@2
        decisions:
          type: array
          items:
            type: object
            properties:
              decisionId:
                type: string
                minLength: 1
                maxLength: 80
              state:
                type: string
                enum:
                  - confirmed
                  - recorded-in-notes
                  - conditional
                  - proposed
                  - deferred
                  - rejected
                  - reversed
              supersedes:
                type: string
                minLength: 1
                maxLength: 80
              condition:
                type: string
                minLength: 1
                maxLength: 500
            required:
              - decisionId
              - state
            additionalProperties: false
          maxItems: 100
        commitments:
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
            required:
              - candidateId
              - evidenceId
              - deliverable
              - dueAsStated
            additionalProperties: false
          maxItems: 100
      required:
        - syntheticOnly
        - mode
        - upstreamSchemaVersion
        - decisions
        - commitments
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: decision-gates-only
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
            required:
              - candidateId
              - evidenceId
              - deliverable
              - dueAsStated
              - decisionGate
              - requiresConfirmation
              - precondition
              - reviveWhen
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
            required:
              - candidateId
              - evidenceId
              - reason
              - supersededBy
            additionalProperties: false
      required:
        - scope
        - candidates
        - excluded
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S017 synthetic meeting decision gates

Call gate(input) in scripts/gate.cjs with the structured synthetic S006@2 fixture.

Keep source evidence and due wording. Exclude rejected and superseded decisions; retain held commitments with their gate.

This decision-gate slice does not assign owners, resolve dates, create tasks, or establish that a meeting record is confirmed.
