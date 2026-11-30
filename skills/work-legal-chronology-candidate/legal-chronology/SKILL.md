---
name: legal-chronology
version: 0.1.0
capability_id: WX-WORK-S119
metadata:
  work:
    stableId: S119
    evalSuiteId: S119
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S119-legal-chronology.md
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
          const: organize-supplied-chronology-evidence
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
        eventIndex:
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
            events:
              type: array
              items:
                type: object
                properties:
                  eventId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  label:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - eventId
                  - label
                additionalProperties: false
              minItems: 1
              maxItems: 30
          required:
            - source
            - matterId
            - jurisdiction
            - events
          additionalProperties: false
        evidence:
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
            statements:
              type: array
              items:
                type: object
                properties:
                  eventId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  statedOn:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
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
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - eventId
                  - statedOn
                  - source
                  - anchor
                additionalProperties: false
              maxItems: 60
          required:
            - source
            - statements
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - eventIndex
        - evidence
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
            - pending-human-review
            - blocked-overlay
        sourceRefs:
          type: object
          properties:
            eventIndex:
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
            evidence:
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
            - eventIndex
            - evidence
          additionalProperties: false
        chronology:
          type: array
          items:
            type: object
            properties:
              date:
                type: string
                format: date
              entries:
                type: array
                items:
                  type: object
                  properties:
                    eventId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    label:
                      type: string
                      minLength: 1
                      maxLength: 160
                    evidence:
                      type: array
                      items:
                        type: object
                        properties:
                          eventId:
                            type: string
                            minLength: 1
                            maxLength: 80
                          statedOn:
                            anyOf:
                              - type: string
                                format: date
                              - type: "null"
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
                          anchor:
                            type: string
                            minLength: 1
                            maxLength: 80
                        required:
                          - eventId
                          - statedOn
                          - source
                          - anchor
                        additionalProperties: false
                      minItems: 1
                      maxItems: 60
                  required:
                    - eventId
                    - label
                    - evidence
                  additionalProperties: false
                minItems: 1
                maxItems: 30
            required:
              - date
              - entries
            additionalProperties: false
          maxItems: 30
        unresolved:
          type: array
          items:
            type: object
            properties:
              eventId:
                type: string
                minLength: 1
                maxLength: 80
              label:
                type: string
                minLength: 1
                maxLength: 160
              status:
                type: string
                enum:
                  - date-unknown
                  - date-incomplete
                  - conflicting-dates
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    eventId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    statedOn:
                      anyOf:
                        - type: string
                          format: date
                        - type: "null"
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
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - eventId
                    - statedOn
                    - source
                    - anchor
                  additionalProperties: false
                maxItems: 60
            required:
              - eventId
              - label
              - status
              - evidence
            additionalProperties: false
          maxItems: 30
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: synthetic-stated-dates-only
            - type: string
              const: shared-date-does-not-establish-order
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-event-index
              - collect-missing-dates
              - review-conflicting-dates
              - review-assembled-chronology
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allEventsDated:
              type: boolean
          required:
            - overlayMatches
            - allEventsDated
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - sourceRefs
        - chronology
        - unresolved
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S119 synthetic legal chronology evidence

Call organize(input) in scripts/organize.cjs with an explicit synthetic event index and source statements.

Group dated events without inferring within-day order. Keep missing, incomplete and competing dates unresolved.

Preserve anchors and wait for human review. Do not announce legal conclusions or trigger workflow actions.
