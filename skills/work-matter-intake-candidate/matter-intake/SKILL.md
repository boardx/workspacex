---
name: matter-intake
version: 0.1.0
capability_id: WX-WORK-S114
metadata:
  work:
    stableId: S114
    evalSuiteId: S114
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S114-matter-intake.md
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
          const: prepare-matter-intake
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            intakeKey:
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
            - intakeKey
            - jurisdiction
            - asOf
          additionalProperties: false
        request:
          type: object
          properties:
            lane:
              anyOf:
                - type: string
                  enum:
                    - contract-review
                    - nda-review
                    - vendor-review
                    - general-matter
                - type: "null"
            requestSource:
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
            requestedReviewBy:
              anyOf:
                - type: string
                  format: date
                - type: "null"
            materials:
              type: array
              items:
                type: object
                properties:
                  type:
                    type: string
                    enum:
                      - request-summary
                      - contract-draft
                      - counterparty-record
                      - business-context
                      - prior-review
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
                  - type
                  - source
                  - anchor
                additionalProperties: false
              maxItems: 30
          required:
            - lane
            - requestSource
            - requestedReviewBy
            - materials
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
            lanes:
              type: array
              items:
                type: object
                properties:
                  lane:
                    type: string
                    enum:
                      - contract-review
                      - nda-review
                      - vendor-review
                      - general-matter
                  requiredSlots:
                    type: array
                    items:
                      type: string
                      enum:
                        - request-summary
                        - contract-draft
                        - counterparty-record
                        - business-context
                        - prior-review
                    minItems: 1
                    maxItems: 5
                  requireRequestedReviewDate:
                    type: boolean
                required:
                  - lane
                  - requiredSlots
                  - requireRequestedReviewDate
                additionalProperties: false
              minItems: 1
              maxItems: 4
          required:
            - source
            - jurisdiction
            - lanes
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - request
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
            intakeKey:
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
            - intakeKey
            - jurisdiction
            - asOf
          additionalProperties: false
        summary:
          type: string
          enum:
            - ready-for-human-triage
            - needs-information
            - blocked-overlay
        recommendedLane:
          anyOf:
            - type: string
              enum:
                - contract-review
                - nda-review
                - vendor-review
                - general-matter
            - type: "null"
        requestedTiming:
          type: object
          properties:
            state:
              type: string
              enum:
                - earlier-than-as-of
                - on-as-of
                - later-than-as-of
                - unspecified
                - blocked-overlay
            requestedReviewBy:
              anyOf:
                - type: string
                  format: date
                - type: "null"
            requestSource:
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
            - state
            - requestedReviewBy
            - requestSource
          additionalProperties: false
        evidence:
          type: object
          properties:
            request:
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
            slots:
              type: array
              items:
                type: object
                properties:
                  type:
                    type: string
                    enum:
                      - request-summary
                      - contract-draft
                      - counterparty-record
                      - business-context
                      - prior-review
                  state:
                    type: string
                    enum:
                      - present
                      - missing
                  materials:
                    type: array
                    items:
                      type: object
                      properties:
                        type:
                          type: string
                          enum:
                            - request-summary
                            - contract-draft
                            - counterparty-record
                            - business-context
                            - prior-review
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
                        - type
                        - source
                        - anchor
                      additionalProperties: false
                    maxItems: 30
                required:
                  - type
                  - state
                  - materials
                additionalProperties: false
              maxItems: 5
          required:
            - request
            - checklist
            - slots
          additionalProperties: false
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: requested-date-is-not-a-legal-deadline
        unknowns:
          type: array
          items:
            type: string
            enum:
              - lane
              - requested-review-date
              - required-material
              - jurisdiction-overlay
          maxItems: 4
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - confirm-lane
              - collect-required-materials
              - confirm-requested-review-date
              - review-past-requested-date
          maxItems: 5
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            laneSupported:
              type: boolean
            materialsComplete:
              type: boolean
          required:
            - overlayMatches
            - laneSupported
            - materialsComplete
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - incomplete-intake
              - requested-date-past
          maxItems: 3
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - recommendedLane
        - requestedTiming
        - evidence
        - assumptions
        - unknowns
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S114 synthetic matter intake

Call prepareIntake(input) in scripts/intake.cjs with the declared lane, explicit requested date, fixed observation date and synthetic source references.

Use only the selected jurisdiction checklist for required evidence slots. Distinguish unknown lane, date and source gaps.

Compare requested dates for triage only. Keep the output pending human review and do not create, route, schedule, publish, or send a matter.
