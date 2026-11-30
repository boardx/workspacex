---
name: lead-triage
version: 1.0.1
capability_id: WX-WORK-S025
metadata:
  work:
    stableId: S025
    evalSuiteId: S025
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S025-lead-triage.md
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
        syntheticOnly:
          type: boolean
          const: true
        organizationId:
          type: string
          minLength: 1
          maxLength: 100
        accountMatch:
          type: string
          enum:
            - unique
            - ambiguous
            - not-queried
        fit:
          anyOf:
            - type: object
              properties:
                state:
                  type: string
                  const: observed
                tier:
                  type: string
                  enum:
                    - A
                    - B
                    - C
                    - fit-only
                    - unscorable
                    - deprioritize
                evidence:
                  type: object
                  properties:
                    recordId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    organizationId:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - recordId
                    - organizationId
                  additionalProperties: false
              required:
                - state
                - tier
                - evidence
              additionalProperties: false
            - type: object
              properties:
                state:
                  type: string
                  const: not-queried
              required:
                - state
              additionalProperties: false
        signals:
          type: object
          properties:
            sourceQuality:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
            messageSpecificity:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
            priorEngagement:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
            timingTrigger:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
          required:
            - sourceQuality
            - messageSpecificity
            - priorEngagement
            - timingTrigger
          additionalProperties: false
      required:
        - syntheticOnly
        - organizationId
        - accountMatch
        - fit
        - signals
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        organizationId:
          type: string
          minLength: 1
          maxLength: 100
        accountMatch:
          type: string
          enum:
            - unique
            - ambiguous
            - not-queried
        fit:
          anyOf:
            - type: object
              properties:
                state:
                  type: string
                  const: observed
                tier:
                  type: string
                  enum:
                    - A
                    - B
                    - C
                    - fit-only
                    - unscorable
                    - deprioritize
                evidence:
                  type: object
                  properties:
                    recordId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    organizationId:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - recordId
                    - organizationId
                  additionalProperties: false
              required:
                - state
                - tier
                - evidence
              additionalProperties: false
            - type: object
              properties:
                state:
                  type: string
                  const: not-queried
              required:
                - state
              additionalProperties: false
        signals:
          type: object
          properties:
            sourceQuality:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
            messageSpecificity:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
            priorEngagement:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
            timingTrigger:
              anyOf:
                - type: object
                  properties:
                    state:
                      type: string
                      const: observed
                    strength:
                      type: string
                      enum:
                        - low
                        - medium
                        - high
                    evidence:
                      type: object
                      properties:
                        recordId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        organizationId:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - recordId
                        - organizationId
                      additionalProperties: false
                  required:
                    - state
                    - strength
                    - evidence
                  additionalProperties: false
                - type: object
                  properties:
                    state:
                      type: string
                      enum:
                        - blank
                        - not-queried
                  required:
                    - state
                  additionalProperties: false
          required:
            - sourceQuality
            - messageSpecificity
            - priorEngagement
            - timingTrigger
          additionalProperties: false
        intent:
          type: object
          properties:
            base:
              type: string
              enum:
                - low
                - medium
                - high
            boostApplied:
              type: boolean
            level:
              type: string
              enum:
                - low
                - medium
                - high
          required:
            - base
            - boostApplied
            - level
          additionalProperties: false
        priority:
          type: string
          enum:
            - P0
            - P1
            - P2
            - hold
        reason:
          type: string
          enum:
            - matrix
            - account-ambiguous
            - account-not-queried
        route:
          type: string
          const: unassigned
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-organization-records-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: human-review-and-routing-required
        validation:
          type: string
          const: checked-source-scope-and-separated-fit-from-intent
        recommendation:
          type: string
          const: review-triage-and-resolve-unconfirmed-account
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - organizationId
        - accountMatch
        - fit
        - signals
        - intent
        - priority
        - reason
        - route
        - assumptions
        - riskFlags
        - validation
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S025 synthetic organizational lead review

Validate synthetic records and call reviewLeadIntake(input) in scripts/review.cjs.

Keep fit and intent independent and hold ambiguous organization records.

Return a review worksheet. Do not route, assign or contact organizations or write CRM.
