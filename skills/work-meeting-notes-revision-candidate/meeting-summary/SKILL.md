---
name: meeting-summary
version: 2.1.0
capability_id: WX-WORK-S006
metadata:
  work:
    stableId: S006
    evalSuiteId: S006
    domain: Shared
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S006-meeting-summary.md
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
        text:
          type: string
          minLength: 1
          maxLength: 16000
      required:
        - materialKind
        - source
        - text
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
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
      $schema: http://json-schema.org/draft-07/schema#
---

# S006 annotated-notes draft

Use scripts/extract.cjs only with the worker-bound notes text.

Supported annotation lines are DECISION D1 | statement, PROPOSAL D2 | statement, CONDITIONAL D3 IF condition | statement and COMMIT D2 | I will deliver something.

REPLACE D1 WITH D4 | statement records a notes-only replacement. It does not verify a reversal or confirm a decision.

Keep notes-line provenance and require confirmation for all commitments. Do not send, assign or treat notes as verified meeting speech.
