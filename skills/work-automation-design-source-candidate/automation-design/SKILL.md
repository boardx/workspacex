---
name: automation-design
version: 0.2.0
capability_id: WX-WORK-S185
metadata:
  work:
    stableId: S185
    evalSuiteId: S185
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S185-automation-design.md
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
          const: human-governance-draft
        proposalSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        steps:
          type: array
          items:
            type: object
            properties:
              stepId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              intent:
                type: string
                enum:
                  - observe
                  - prepare-draft
                  - request-human-review
                  - propose-external-effect
              ownerRole:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              decision:
                anyOf:
                  - type: object
                    properties:
                      decisionId:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      proposalSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      evidenceRef:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      reviewerRole:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                    required:
                      - decisionId
                      - proposalSha256
                      - evidenceRef
                      - reviewerRole
                    additionalProperties: false
                  - type: "null"
            required:
              - stepId
              - intent
              - ownerRole
              - evidenceRef
              - decision
            additionalProperties: false
          minItems: 1
          maxItems: 20
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            outline:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            decisions:
              type: array
              items:
                type: object
                properties:
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 160
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - versionId
                  - sha256
                  - artifactId
                additionalProperties: false
              maxItems: 20
          required:
            - projectId
            - outline
            - decisions
          additionalProperties: false
      required:
        - syntheticOnly
        - scope
        - proposalSha256
        - steps
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-automation-governance-draft
        proposalSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        steps:
          type: array
          items:
            type: object
            properties:
              stepId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              intent:
                type: string
                enum:
                  - observe
                  - prepare-draft
                  - request-human-review
                  - propose-external-effect
              ownerRole:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              decision:
                anyOf:
                  - type: object
                    properties:
                      decisionId:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      proposalSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      evidenceRef:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      reviewerRole:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                    required:
                      - decisionId
                      - proposalSha256
                      - evidenceRef
                      - reviewerRole
                    additionalProperties: false
                  - type: "null"
              reviewRequired:
                type: boolean
              blockers:
                type: array
                items:
                  type: string
                  enum:
                    - step-evidence-missing
                    - decision-reference-missing
                    - stale-decision-reference
                    - reviewer-conflicts-with-owner
                maxItems: 4
            required:
              - stepId
              - intent
              - ownerRole
              - evidenceRef
              - decision
              - reviewRequired
              - blockers
            additionalProperties: false
          minItems: 1
          maxItems: 20
        status:
          type: string
          enum:
            - ready-for-human-review
            - needs-resolution
        humanDecisionRequired:
          type: boolean
          const: true
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            outline:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            decisions:
              type: array
              items:
                type: object
                properties:
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 160
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - versionId
                  - sha256
                  - artifactId
                additionalProperties: false
              maxItems: 20
          required:
            - projectId
            - outline
            - decisions
          additionalProperties: false
      required:
        - scope
        - proposalSha256
        - steps
        - status
        - humanDecisionRequired
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S185 human automation governance outline

The worker passes authorized current synthetic outline and decision-reference files to scripts/outline.cjs.

Check evidence and proposal alignment, flag owner-reviewer conflicts, and leave every decision to a human.
