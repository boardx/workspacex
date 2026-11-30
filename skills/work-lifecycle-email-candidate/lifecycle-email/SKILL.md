---
name: lifecycle-email
version: 0.1.0
capability_id: WX-WORK-S055
metadata:
  work:
    stableId: S055
    evalSuiteId: S055
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S055-lifecycle-email.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/emails/SKILL.md
        commit: 2bf95edb4ebd37198ab7fd18b99ba95c2145ec64
        license: MIT
        strategy: reference-only
        copied: false
      - repo: AgriciDaniel/claude-seo
        path: skills/seo-content/SKILL.md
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
            sequenceRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-lifecycle-sequence
          required:
            - projectId
            - sequenceRef
            - intent
          additionalProperties: false
        stages:
          type: array
          items:
            type: object
            properties:
              stage:
                type: string
                enum:
                  - entry-review
                  - progress-review
              content:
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
              - stage
              - content
            additionalProperties: false
          minItems: 2
          maxItems: 2
        fixtures:
          type: array
          items:
            type: object
            properties:
              caseId:
                type: string
                pattern: ^fixture-[1-9]\d{0,7}$
              eligibility:
                type: string
                enum:
                  - declared-in-fixture
                  - unknown
                  - declined
              coverage:
                type: string
                enum:
                  - complete-fixture
                  - partial-fixture
              events:
                type: array
                items:
                  type: object
                  properties:
                    eventId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    ordinal:
                      type: integer
                      minimum: 1
                      maximum: 100
                    kind:
                      type: string
                      enum:
                        - entry
                        - progress
                        - completion
                        - withdrawal
                    source:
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
                    - eventId
                    - ordinal
                    - kind
                    - source
                  additionalProperties: false
                maxItems: 20
            required:
              - caseId
              - eligibility
              - coverage
              - events
            additionalProperties: false
          minItems: 1
          maxItems: 30
      required:
        - syntheticOnly
        - scope
        - stages
        - fixtures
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
            sequenceRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-lifecycle-sequence
          required:
            - projectId
            - sequenceRef
            - intent
          additionalProperties: false
        stages:
          type: array
          items:
            type: object
            properties:
              stage:
                type: string
                enum:
                  - entry-review
                  - progress-review
              content:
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
              - stage
              - content
            additionalProperties: false
          minItems: 2
          maxItems: 2
        decisions:
          type: array
          items:
            type: object
            properties:
              caseId:
                type: string
                pattern: ^fixture-[1-9]\d{0,7}$
              status:
                type: string
                enum:
                  - draft-stage-for-review
                  - held-for-review
                  - suppressed-in-fixture
              reason:
                type: string
                enum:
                  - eligible-fixture-sequence
                  - withdrawal-recorded
                  - completion-recorded
                  - eligibility-declined
                  - eligibility-unknown
                  - partial-fixture-coverage
                  - missing-entry
                  - conflicting-event-sequence
              proposedStage:
                anyOf:
                  - type: object
                    properties:
                      stage:
                        type: string
                        enum:
                          - entry-review
                          - progress-review
                      content:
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
                      - stage
                      - content
                    additionalProperties: false
                  - type: "null"
              evaluatedEvents:
                type: array
                items:
                  type: object
                  properties:
                    eventId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    ordinal:
                      type: integer
                      minimum: 1
                      maximum: 100
                    kind:
                      type: string
                      enum:
                        - entry
                        - progress
                        - completion
                        - withdrawal
                    source:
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
                    - eventId
                    - ordinal
                    - kind
                    - source
                  additionalProperties: false
                maxItems: 20
            required:
              - caseId
              - status
              - reason
              - proposedStage
              - evaluatedEvents
            additionalProperties: false
          minItems: 1
          maxItems: 30
        assumption:
          type: string
          const: synthetic-sequence-events-and-stages-only
        validation:
          type: string
          const: checked-synthetic-order-and-suppression
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: no-mailing-authorization
        recommendation:
          type: string
          const: review-stage-references-and-held-fixtures
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - stages
        - decisions
        - assumption
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S055 synthetic lifecycle sequence review

Validate bounded fixture stages and cases and call reviewLifecycleSequence(input) in scripts/review.cjs.

Separate eligible draft-stage references, suppressed cases and unknown evidence.

Return metadata for human review only. Do not acquire recipients, schedule, send or contact providers.
