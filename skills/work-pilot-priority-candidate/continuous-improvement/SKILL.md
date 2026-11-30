---
name: continuous-improvement
version: 1.0.2
capability_id: WX-WORK-S156
metadata:
  work:
    stableId: S156
    evalSuiteId: S156
    domain: Operations
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S156-continuous-improvement.md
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
        mode:
          type: string
          const: plan-from-rca
        rootCauseIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
          minItems: 1
          maxItems: 24
        maxConcurrentPilots:
          type: integer
          minimum: 1
          maximum: 12
        activePilots:
          type: integer
          minimum: 0
          maximum: 12
        candidates:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              rootCauseId:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
                  - type: "null"
              disposition:
                type: string
                enum:
                  - accepted-fixture
                  - rejected-fixture
                  - not-screened
              impact:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 1000
                  - type: "null"
              confidence:
                anyOf:
                  - type: string
                    enum:
                      - confirmed
                      - provisional
                      - low
                  - type: "null"
              effort:
                anyOf:
                  - type: object
                    properties:
                      hours:
                        type: integer
                        minimum: 1
                        maximum: 10000
                      basis:
                        type: string
                        enum:
                          - owner-stated
                          - s154
                      ref:
                        type: string
                        pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
                    required:
                      - hours
                      - basis
                      - ref
                    additionalProperties: false
                  - type: "null"
            required:
              - id
              - rootCauseId
              - disposition
              - impact
              - confidence
              - effort
            additionalProperties: false
          minItems: 1
          maxItems: 24
      required:
        - syntheticOnly
        - mode
        - rootCauseIds
        - maxConcurrentPilots
        - activePilots
        - candidates
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        availableSlots:
          type: integer
          minimum: 0
          maximum: 12
        ranked:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              rootCauseId:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              numerator:
                type: integer
                minimum: 1
                maximum: 3000
              denominator:
                type: integer
                minimum: 1
                maximum: 10000
              effortRef:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              disposition:
                type: string
                enum:
                  - proposed-pilot
                  - queued
            required:
              - id
              - rootCauseId
              - numerator
              - denominator
              - effortRef
              - disposition
            additionalProperties: false
          maxItems: 24
        held:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              reason:
                type: string
                enum:
                  - ungrounded
                  - not-accepted
                  - missing-priority-input
            required:
              - id
              - reason
            additionalProperties: false
          maxItems: 24
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - availableSlots
        - ranked
        - held
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S156 offline pilot priority planning

Call plan(input) in scripts/plan.cjs to rank rooted synthetic proposals.

Preserve unknown inputs and report planning slots without authorizing trials.
