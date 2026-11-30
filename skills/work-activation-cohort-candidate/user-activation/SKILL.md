---
name: user-activation
version: 1.0.1
capability_id: WX-WORK-S074
metadata:
  work:
    stableId: S074
    evalSuiteId: S074
    domain: Product
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S074-user-activation.md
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
        unit:
          type: string
          enum:
            - user
            - account
        dataCutoff:
          type: string
          pattern: ^\d{4}-\d{2}-\d{2}$
        eventTaxonomy:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
            pattern: ^[a-zA-Z0-9_-]+$
          minItems: 1
          maxItems: 40
        consentCoverage:
          type: string
          enum:
            - complete
            - pre-consent-dropped
            - unknown
        retention:
          type: object
          properties:
            event:
              type: string
              minLength: 1
              maxLength: 100
              pattern: ^[a-zA-Z0-9_-]+$
            horizonDays:
              type: integer
              minimum: 1
              maximum: 180
            activeRule:
              type: string
              const: any
          required:
            - event
            - horizonDays
            - activeRule
          additionalProperties: false
        candidate:
          type: object
          properties:
            event:
              type: string
              minLength: 1
              maxLength: 100
              pattern: ^[a-zA-Z0-9_-]+$
            threshold:
              type: integer
              minimum: 1
              maximum: 20
            windowDays:
              type: integer
              minimum: 1
              maximum: 30
          required:
            - event
            - threshold
            - windowDays
          additionalProperties: false
        subjects:
          type: array
          items:
            type: object
            properties:
              subjectId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              unit:
                type: string
                enum:
                  - user
                  - account
              signUpDate:
                type: string
                pattern: ^\d{4}-\d{2}-\d{2}$
              events:
                type: array
                items:
                  type: object
                  properties:
                    eventId:
                      type: string
                      minLength: 1
                      maxLength: 100
                      pattern: ^[a-zA-Z0-9_-]+$
                    kind:
                      type: string
                      minLength: 1
                      maxLength: 100
                      pattern: ^[a-zA-Z0-9_-]+$
                    at:
                      type: string
                      pattern: ^\d{4}-\d{2}-\d{2}$
                  required:
                    - eventId
                    - kind
                    - at
                  additionalProperties: false
                maxItems: 100
            required:
              - subjectId
              - unit
              - signUpDate
              - events
            additionalProperties: false
          maxItems: 500
      required:
        - syntheticOnly
        - unit
        - dataCutoff
        - eventTaxonomy
        - consentCoverage
        - retention
        - candidate
        - subjects
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-activation-coverage
        unit:
          type: string
          enum:
            - user
            - account
        population:
          type: object
          properties:
            observed:
              type: integer
              minimum: 0
            eligible:
              type: integer
              minimum: 0
            censored:
              type: integer
              minimum: 0
            activated:
              type: integer
              minimum: 0
          required:
            - observed
            - eligible
            - censored
            - activated
          additionalProperties: false
        activationCoverage:
          anyOf:
            - type: number
              minimum: 0
              maximum: 1
            - type: "null"
        topOfFunnelBiased:
          type: boolean
        retentionEvaluated:
          type: boolean
          const: false
      required:
        - mode
        - unit
        - population
        - activationCoverage
        - topOfFunnelBiased
        - retentionEvaluated
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S074 synthetic activation cohort coverage

Validate the structured synthetic fixture and call coverage(input) in scripts/cohort.cjs.

Use UTC calendar dates and a half-open activation window. Exclude censored subjects from the denominator and report possibly biased consent coverage.

Return aggregate counts for one frozen synthetic candidate only. This does not evaluate retention, analyze personal data, or select an activation definition.
