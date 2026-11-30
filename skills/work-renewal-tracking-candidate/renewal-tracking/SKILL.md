---
name: renewal-tracking
version: 0.1.0
capability_id: WX-WORK-S116
metadata:
  work:
    stableId: S116
    evalSuiteId: S116
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S116-renewal-tracking.md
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
          const: track-supplied-renewal-terms
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            asOf:
              type: string
              format: date
          required:
            - projectId
            - jurisdiction
            - asOf
          additionalProperties: false
        register:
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
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            reviewLeadDays:
              type: integer
              minimum: 0
              maximum: 3650
            agreements:
              type: array
              items:
                type: object
                properties:
                  agreementId:
                    type: string
                    minLength: 1
                    maxLength: 80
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
                  termsAnchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                  automatic:
                    type:
                      - boolean
                      - "null"
                  renewalOn:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
                  noticeDays:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 3650
                      - type: "null"
                  recordedNotice:
                    anyOf:
                      - type: object
                        properties:
                          sentOn:
                            type: string
                            format: date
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
                          - sentOn
                          - source
                          - anchor
                        additionalProperties: false
                      - type: "null"
                required:
                  - agreementId
                  - source
                  - termsAnchor
                  - automatic
                  - renewalOn
                  - noticeDays
                  - recordedNotice
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - jurisdiction
            - reviewLeadDays
            - agreements
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - register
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
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            asOf:
              type: string
              format: date
          required:
            - projectId
            - jurisdiction
            - asOf
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        sourceRefs:
          type: object
          properties:
            register:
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
            - register
          additionalProperties: false
        renewals:
          type: array
          items:
            type: object
            properties:
              agreementId:
                type: string
                minLength: 1
                maxLength: 80
              terms:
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
                  termsAnchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                  automatic:
                    type:
                      - boolean
                      - "null"
                  renewalOn:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
                  noticeDays:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 3650
                      - type: "null"
                required:
                  - source
                  - termsAnchor
                  - automatic
                  - renewalOn
                  - noticeDays
                additionalProperties: false
              notice:
                anyOf:
                  - type: object
                    properties:
                      sentOn:
                        type: string
                        format: date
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
                      - sentOn
                      - source
                      - anchor
                    additionalProperties: false
                  - type: "null"
              cutoff:
                anyOf:
                  - type: string
                    format: date
                  - type: "null"
              daysUntilCutoff:
                anyOf:
                  - type: integer
                  - type: "null"
              status:
                type: string
                enum:
                  - not-automatic
                  - terms-unknown
                  - notice-date-unverified
                  - recorded-on-time
                  - recorded-after-cutoff
                  - cutoff-passed-without-record
                  - due-today
                  - within-review-window
                  - outside-review-window
            required:
              - agreementId
              - terms
              - notice
              - cutoff
              - daysUntilCutoff
              - status
            additionalProperties: false
          maxItems: 40
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: calendar-days-from-supplied-terms-only
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-register
              - confirm-missing-terms-or-notice
              - review-upcoming-cutoff
              - review-past-cutoff
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            termsComplete:
              type: boolean
          required:
            - overlayMatches
            - termsComplete
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - sourceRefs
        - renewals
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S116 synthetic renewal notice tracking

Call track(input) in scripts/track.cjs with fixed synthetic agreement terms and notice records.

Use the supplied as-of date and subtract explicit calendar days. Keep missing or future notice evidence unresolved.

Return a private review draft. Do not send notices, renew an agreement or schedule reminders.
