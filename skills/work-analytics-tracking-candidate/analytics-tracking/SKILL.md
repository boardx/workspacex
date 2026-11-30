---
name: analytics-tracking
version: 0.1.0
capability_id: WX-WORK-S059
metadata:
  work:
    stableId: S059
    evalSuiteId: S059
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S059-analytics-tracking.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/conversion-tracking/SKILL.md
        commit: 2bf95edb4ebd37198ab7fd18b99ba95c2145ec64
        license: MIT
        strategy: reference-only
        copied: false
      - repo: AgriciDaniel/claude-seo
        path: extensions/posthog/skills/seo-posthog/SKILL.md
        commit: 5d7d85ef32ade08dd4265cb678af8357ca6e6098
        license: MIT
        strategy: reference-only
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
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            measurementPlanRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-event-contract
          required:
            - projectId
            - measurementPlanRef
            - intent
          additionalProperties: false
        sources:
          type: object
          properties:
            contract:
              type: object
              properties:
                sourceId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
            fixture:
              type: object
              properties:
                sourceId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
          required:
            - contract
            - fixture
          additionalProperties: false
        plan:
          type: array
          items:
            type: object
            properties:
              event:
                type: string
                enum:
                  - campaign-view
                  - checkout-step
                  - conversion
                  - form-completed
              properties:
                type: array
                items:
                  type: object
                  properties:
                    field:
                      type: string
                      enum:
                        - campaign-code
                        - channel
                        - placement
                        - conversion-kind
                    required:
                      type: boolean
                    allowedCodes:
                      type: array
                      items:
                        type: string
                        pattern: ^[a-z0-9][a-z0-9_-]{0,39}$
                      minItems: 1
                      maxItems: 20
                  required:
                    - field
                    - required
                    - allowedCodes
                  additionalProperties: false
                minItems: 1
                maxItems: 4
              minAcceptedFixtures:
                type: integer
                minimum: 1
                maximum: 20
            required:
              - event
              - properties
              - minAcceptedFixtures
            additionalProperties: false
          minItems: 1
          maxItems: 4
        samples:
          type: array
          items:
            type: object
            properties:
              sampleId:
                type: string
                pattern: ^fixture-[1-9]\d{0,7}$
              event:
                type: string
                enum:
                  - campaign-view
                  - checkout-step
                  - conversion
                  - form-completed
              properties:
                type: array
                items:
                  type: object
                  properties:
                    field:
                      type: string
                      enum:
                        - campaign-code
                        - channel
                        - placement
                        - conversion-kind
                    value:
                      type: string
                      pattern: ^[a-z0-9][a-z0-9_-]{0,39}$
                  required:
                    - field
                    - value
                  additionalProperties: false
                maxItems: 4
            required:
              - sampleId
              - event
              - properties
            additionalProperties: false
          maxItems: 80
      required:
        - syntheticOnly
        - scope
        - sources
        - plan
        - samples
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 160
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            measurementPlanRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-event-contract
          required:
            - projectId
            - measurementPlanRef
            - intent
          additionalProperties: false
        sources:
          type: object
          properties:
            contract:
              type: object
              properties:
                sourceId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
            fixture:
              type: object
              properties:
                sourceId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
          required:
            - contract
            - fixture
          additionalProperties: false
        state:
          type: string
          enum:
            - fixture-ready-for-review
            - fixture-gaps-present
        coverage:
          type: array
          items:
            type: object
            properties:
              event:
                type: string
                enum:
                  - campaign-view
                  - checkout-step
                  - conversion
                  - form-completed
              minAcceptedFixtures:
                type: integer
                minimum: 1
                maximum: 20
              conformingFixtures:
                type: integer
                minimum: 0
                maximum: 80
              status:
                type: string
                enum:
                  - covered
                  - insufficient-conforming-fixtures
            required:
              - event
              - minAcceptedFixtures
              - conformingFixtures
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 4
        results:
          type: array
          items:
            type: object
            properties:
              sampleId:
                type: string
                pattern: ^fixture-[1-9]\d{0,7}$
              event:
                type: string
                enum:
                  - campaign-view
                  - checkout-step
                  - conversion
                  - form-completed
              status:
                type: string
                enum:
                  - conforms
                  - violates-contract
                  - event-outside-plan
              issues:
                type: array
                items:
                  type: object
                  properties:
                    field:
                      type: string
                      enum:
                        - campaign-code
                        - channel
                        - placement
                        - conversion-kind
                    kind:
                      type: string
                      enum:
                        - required-field-missing
                        - field-outside-plan
                        - code-not-allowed
                  required:
                    - field
                    - kind
                  additionalProperties: false
                maxItems: 8
            required:
              - sampleId
              - event
              - status
              - issues
            additionalProperties: false
          maxItems: 80
        validation:
          type: string
          const: checked-declared-event-fields-and-codes
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-enumerated-event-metadata
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: no-live-instrumentation-verified
        recommendation:
          type: string
          const: review-fixture-coverage-and-mismatches
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - sources
        - state
        - coverage
        - results
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S059 synthetic event contract verification

Validate bounded synthetic fixtures and call verifyTrackingFixtures(input) in scripts/verify.cjs.

Keep field-level mismatches, undeclared events and incomplete fixture coverage visible.

Return a draft review only. Do not deploy instrumentation, access providers or collect real events.
