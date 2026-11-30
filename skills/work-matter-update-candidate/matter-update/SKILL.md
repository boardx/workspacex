---
name: matter-update
version: 0.1.0
capability_id: WX-WORK-S115
metadata:
  work:
    stableId: S115
    evalSuiteId: S115
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S115-matter-update.md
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
          const: prepare-matter-status-update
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
        baseline:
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
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            observedOn:
              type: string
              format: date
            stage:
              anyOf:
                - type: object
                  properties:
                    value:
                      type: string
                      enum:
                        - intake
                        - review
                        - awaiting-decision
                        - closed
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - value
                    - anchor
                  additionalProperties: false
                - type: "null"
            blockers:
              type: array
              items:
                type: object
                properties:
                  blockerId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  state:
                    type: string
                    enum:
                      - open
                      - cleared
                      - unknown
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - blockerId
                  - state
                  - anchor
                additionalProperties: false
              maxItems: 30
          required:
            - source
            - matterId
            - jurisdiction
            - observedOn
            - stage
            - blockers
          additionalProperties: false
        current:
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
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            observedOn:
              type: string
              format: date
            stage:
              anyOf:
                - type: object
                  properties:
                    value:
                      type: string
                      enum:
                        - intake
                        - review
                        - awaiting-decision
                        - closed
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - value
                    - anchor
                  additionalProperties: false
                - type: "null"
            blockers:
              type: array
              items:
                type: object
                properties:
                  blockerId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  state:
                    type: string
                    enum:
                      - open
                      - cleared
                      - unknown
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - blockerId
                  - state
                  - anchor
                additionalProperties: false
              maxItems: 30
          required:
            - source
            - matterId
            - jurisdiction
            - observedOn
            - stage
            - blockers
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - baseline
        - current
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
            - draft-for-human-review
            - blocked-overlay
        evidence:
          type: object
          properties:
            baseline:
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
            current:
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
            - baseline
            - current
          additionalProperties: false
        stage:
          type: object
          properties:
            status:
              type: string
              enum:
                - changed
                - unchanged
                - current-unknown
                - baseline-unknown
                - blocked-overlay
            baseline:
              anyOf:
                - type: object
                  properties:
                    value:
                      type: string
                      enum:
                        - intake
                        - review
                        - awaiting-decision
                        - closed
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - value
                    - anchor
                  additionalProperties: false
                - type: "null"
            current:
              anyOf:
                - type: object
                  properties:
                    value:
                      type: string
                      enum:
                        - intake
                        - review
                        - awaiting-decision
                        - closed
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - value
                    - anchor
                  additionalProperties: false
                - type: "null"
          required:
            - status
            - baseline
            - current
          additionalProperties: false
        blockerUpdates:
          type: array
          items:
            type: object
            properties:
              blockerId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - newly-observed
                  - changed
                  - unchanged
                  - no-current-evidence
                  - current-unknown
              baseline:
                anyOf:
                  - type: object
                    properties:
                      blockerId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      state:
                        type: string
                        enum:
                          - open
                          - cleared
                          - unknown
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - blockerId
                      - state
                      - anchor
                    additionalProperties: false
                  - type: "null"
              current:
                anyOf:
                  - type: object
                    properties:
                      blockerId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      state:
                        type: string
                        enum:
                          - open
                          - cleared
                          - unknown
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - blockerId
                      - state
                      - anchor
                    additionalProperties: false
                  - type: "null"
            required:
              - blockerId
              - status
              - baseline
              - current
            additionalProperties: false
          maxItems: 60
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: absence-does-not-clear-a-blocker
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-snapshots
              - confirm-current-stage
              - reconcile-missing-blocker-evidence
              - review-open-blockers
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            currentStageEvidenced:
              type: boolean
            allBlockersEvidenced:
              type: boolean
          required:
            - overlayMatches
            - currentStageEvidenced
            - allBlockersEvidenced
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - stage-unverified
              - blocker-evidence-gap
              - open-blocker
          maxItems: 4
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - stage
        - blockerUpdates
        - assumptions
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S115 synthetic matter update

Call draftUpdate(input) in scripts/update.cjs with two fixed authorized synthetic matter snapshots.

Preserve stage and blocker evidence, and distinguish explicit clearance from an absent or unknown blocker.

Return a private review draft. Do not send an update, mutate the matter or change workflow state.
