---
name: roadmap-planning
version: 1.0.1
capability_id: WX-WORK-S069
metadata:
  work:
    stableId: S069
    evalSuiteId: S069
    domain: Product
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S069-roadmap-planning.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
      - zh-CN
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        outcomeIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
            pattern: ^[a-zA-Z0-9_-]+$
          maxItems: 50
        items:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              requestedHorizon:
                type: string
                enum:
                  - now
                  - next
                  - later
              outcomeId:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                    pattern: ^[a-zA-Z0-9_-]+$
                  - type: "null"
              dependencies:
                type: array
                items:
                  type: object
                  properties:
                    itemId:
                      type: string
                      minLength: 1
                      maxLength: 100
                      pattern: ^[a-zA-Z0-9_-]+$
                    type:
                      type: string
                      enum:
                        - technical
                        - team
                        - external
                        - knowledge
                        - sequential
                    acknowledged:
                      type: boolean
                  required:
                    - itemId
                    - type
                    - acknowledged
                  additionalProperties: false
                maxItems: 25
            required:
              - itemId
              - requestedHorizon
              - outcomeId
              - dependencies
            additionalProperties: false
          minItems: 1
          maxItems: 100
      required:
        - syntheticOnly
        - outcomeIds
        - items
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-roadmap-dependency-preflight
        placements:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              outcomeId:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                    pattern: ^[a-zA-Z0-9_-]+$
                  - type: "null"
              requestedHorizon:
                type: string
                enum:
                  - now
                  - next
                  - later
              effectiveHorizon:
                type: string
                enum:
                  - now
                  - next
                  - later
              waitingForAcknowledgement:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                  pattern: ^[a-zA-Z0-9_-]+$
                maxItems: 25
            required:
              - itemId
              - outcomeId
              - requestedHorizon
              - effectiveHorizon
              - waitingForAcknowledgement
            additionalProperties: false
          minItems: 1
          maxItems: 100
        adjustments:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              from:
                type: string
                enum:
                  - now
                  - next
                  - later
              to:
                type: string
                enum:
                  - now
                  - next
                  - later
              reason:
                type: string
                enum:
                  - unanchored-outcome
                  - dependency-later
              dependencyIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                  pattern: ^[a-zA-Z0-9_-]+$
                maxItems: 25
            required:
              - itemId
              - from
              - to
              - reason
              - dependencyIds
            additionalProperties: false
          maxItems: 200
        planStatus:
          type: string
          const: not-committed
      required:
        - mode
        - placements
        - adjustments
        - planStatus
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S069 synthetic roadmap dependency preflight

Validate the structured synthetic fixture and call preflight(input) in scripts/preflight.cjs.

Reject dependency cycles and defer items without outcomes or prerequisites in later horizons. Keep cross-team and external acknowledgements visible.

This is a synthetic dependency and horizon preview only. It does not reconcile actual capacity, commit work, or communicate externally.
