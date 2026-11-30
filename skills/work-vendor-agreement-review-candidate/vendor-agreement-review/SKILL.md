---
name: vendor-agreement-review
version: 0.1.0
capability_id: WX-WORK-S105
metadata:
  work:
    stableId: S105
    evalSuiteId: S105
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S105-vendor-agreement-review.md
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
          const: triage-vendor-service-commitments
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
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        agreement:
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
            commitments:
              type: array
              items:
                type: object
                properties:
                  serviceId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  window:
                    type: string
                    enum:
                      - calendar-month
                      - calendar-quarter
                  uptimeBps:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  anchor:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 1000
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                required:
                  - serviceId
                  - window
                  - uptimeBps
                  - anchor
                additionalProperties: false
              maxItems: 30
            renewal:
              anyOf:
                - type: object
                  properties:
                    automatic:
                      type:
                        - boolean
                        - "null"
                    noticeDays:
                      anyOf:
                        - type: integer
                          minimum: 0
                          maximum: 3650
                        - type: "null"
                    anchor:
                      type: object
                      properties:
                        blockId:
                          type: string
                          minLength: 1
                          maxLength: 80
                        quote:
                          type: string
                          minLength: 1
                          maxLength: 1000
                      required:
                        - blockId
                        - quote
                      additionalProperties: false
                  required:
                    - automatic
                    - noticeDays
                    - anchor
                  additionalProperties: false
                - type: "null"
          required:
            - source
            - commitments
            - renewal
          additionalProperties: false
        checklist:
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
            services:
              type: array
              items:
                type: object
                properties:
                  serviceId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  window:
                    type: string
                    enum:
                      - calendar-month
                      - calendar-quarter
                  minUptimeBps:
                    type: integer
                    minimum: 0
                    maximum: 10000
                required:
                  - serviceId
                  - window
                  - minUptimeBps
                additionalProperties: false
              minItems: 1
              maxItems: 20
            maxNoticeDays:
              type: integer
              minimum: 0
              maximum: 3650
          required:
            - source
            - jurisdiction
            - services
            - maxNoticeDays
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - agreement
        - checklist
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
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-review
            - blocked-overlay
        evidence:
          type: object
          properties:
            agreement:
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
            checklist:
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
            - agreement
            - checklist
          additionalProperties: false
        services:
          type: array
          items:
            type: object
            properties:
              serviceId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - meets-floor
                  - below-floor
                  - missing
                  - window-mismatch
                  - conflicting
                  - overlay-mismatch
              deltaBps:
                anyOf:
                  - type: integer
                    minimum: -10000
                    maximum: 10000
                  - type: "null"
              anchors:
                type: array
                items:
                  type: object
                  properties:
                    blockId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    quote:
                      type: string
                      minLength: 1
                      maxLength: 1000
                  required:
                    - blockId
                    - quote
                  additionalProperties: false
                maxItems: 30
            required:
              - serviceId
              - status
              - deltaBps
              - anchors
            additionalProperties: false
          minItems: 1
          maxItems: 20
        renewal:
          type: object
          properties:
            status:
              type: string
              enum:
                - within-limit
                - above-limit
                - not-automatic
                - unknown
                - overlay-mismatch
            noticeDays:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 3650
                - type: "null"
            anchor:
              anyOf:
                - type: object
                  properties:
                    blockId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    quote:
                      type: string
                      minLength: 1
                      maxLength: 1000
                  required:
                    - blockId
                    - quote
                  additionalProperties: false
                - type: "null"
          required:
            - status
            - noticeDays
            - anchor
          additionalProperties: false
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-service-and-renewal-checklist
        unknownServiceIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 20
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - confirm-service-terms
              - review-service-deviations
              - confirm-renewal-terms
              - review-renewal-notice
          maxItems: 5
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            servicesMeetFloor:
              type: boolean
            renewalKnown:
              type: boolean
          required:
            - overlayMatches
            - servicesMeetFloor
            - renewalKnown
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - service-unknown
              - service-deviation
              - renewal-unknown
              - renewal-deviation
          maxItems: 5
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - services
        - renewal
        - assumptions
        - unknownServiceIds
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S105 synthetic vendor service and renewal triage

Call triage(input) in scripts/triage.cjs with synthetic fixed service commitments and review checklist.

Only compare uptime in the declared measurement window. Keep missing or conflicting commitments distinct and preserve anchors.

Flag the explicit automatic-renewal notice against the supplied threshold. If the jurisdiction overlay differs, suppress quotations and block. Always require human review.
