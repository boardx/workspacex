---
name: renewal-radar
version: 1.1.0
capability_id: WX-WORK-S033
metadata:
  work:
    stableId: S033
    evalSuiteId: S033
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S033-renewal-radar.md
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
          const: radar
        scope:
          type: object
          properties:
            projectId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            asOf:
              type: string
              format: date
            windowDays:
              type: integer
              minimum: 1
              maximum: 365
          required:
            - projectId
            - asOf
            - windowDays
          additionalProperties: false
        snapshot:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            contracts:
              type: array
              items:
                type: object
                properties:
                  contractId:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                  expiresOn:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
                  autoRenews:
                    type:
                      - boolean
                      - "null"
                  noticeDays:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 365
                      - type: "null"
                  signal:
                    anyOf:
                      - type: string
                        enum:
                          - non-renewal-notice-received
                          - health-red
                          - open-escalation
                          - recent-activity
                      - type: "null"
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - contractId
                  - expiresOn
                  - autoRenews
                  - noticeDays
                  - signal
                  - anchor
                additionalProperties: false
              maxItems: 50
          required:
            - source
            - contracts
          additionalProperties: false
        policy:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            internalLeadDays:
              type: integer
              minimum: 0
              maximum: 120
            procurementLeadDays:
              type: integer
              minimum: 0
              maximum: 120
          required:
            - source
            - internalLeadDays
            - procurementLeadDays
          additionalProperties: false
      required:
        - syntheticOnly
        - mode
        - scope
        - snapshot
        - policy
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          const: pending-renewal-review
        scope:
          type: object
          properties:
            projectId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            asOf:
              type: string
              format: date
            windowDays:
              type: integer
              minimum: 1
              maximum: 365
          required:
            - projectId
            - asOf
            - windowDays
          additionalProperties: false
        evidence:
          type: object
          properties:
            snapshot:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            policy:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - snapshot
            - policy
          additionalProperties: false
        calendar:
          type: array
          items:
            type: object
            properties:
              contractId:
                type: string
                pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
              anchor:
                type: string
                pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
              expiresOn:
                anyOf:
                  - type: string
                    format: date
                  - type: "null"
              noticeDeadline:
                anyOf:
                  - type: string
                    format: date
                  - type: "null"
              actionBy:
                anyOf:
                  - type: string
                    format: date
                  - type: "null"
              verdict:
                type: string
                enum:
                  - at-risk
                  - needs-attention
                  - on-track
                  - insufficient-evidence
              reason:
                type: string
                enum:
                  - non-renewal-notice-received
                  - health-red
                  - open-escalation
                  - recent-activity
                  - terms-unverified
                  - signals-unverified
            required:
              - contractId
              - anchor
              - expiresOn
              - noticeDeadline
              - actionBy
              - verdict
              - reason
            additionalProperties: false
          maxItems: 50
        unknowns:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
          maxItems: 50
        riskFlags:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
          maxItems: 50
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-utc-calendar-days
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - verify-missing-terms-or-signals
              - review-flagged-renewals
          maxItems: 2
        validation:
          type: object
          properties:
            completeWithinWindow:
              type: boolean
          required:
            - completeWithinWindow
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - evidence
        - calendar
        - unknowns
        - riskFlags
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S033 synthetic renewal decision calendar

Call review(input) in scripts/review.cjs with synthetic contracts and an exact internal lead-day policy.

Calculate action dates from supplied notice terms and order by the resulting dates. Keep missing terms and signals explicit.

Return a pending renewal calendar. No external action or definitive commercial decision.
