---
name: social-distribution
version: 0.1.0
capability_id: WX-WORK-S054
metadata:
  work:
    stableId: S054
    evalSuiteId: S054
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S054-social-distribution.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/social/SKILL.md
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
            briefId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-social-distribution-readiness
          required:
            - projectId
            - briefId
            - intent
          additionalProperties: false
        variants:
          type: array
          items:
            type: object
            properties:
              ref:
                type: object
                properties:
                  projectId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  briefId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  channel:
                    type: string
                    enum:
                      - compact-feed
                      - community-note
                  contentSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                required:
                  - projectId
                  - briefId
                  - artifactId
                  - versionId
                  - channel
                  - contentSha256
                additionalProperties: false
              authorRef:
                type: string
                minLength: 1
                maxLength: 100
              text:
                type: string
                minLength: 1
                maxLength: 2400
                pattern: ^[^\uD800-\uDFFF]+$
              maxScalars:
                type: integer
                minimum: 1
                maximum: 1200
            required:
              - ref
              - authorRef
              - text
              - maxScalars
            additionalProperties: false
          minItems: 1
          maxItems: 2
        reviews:
          type: array
          items:
            type: object
            properties:
              reviewId:
                type: string
                minLength: 1
                maxLength: 100
              reviewerRef:
                type: string
                minLength: 1
                maxLength: 100
              appliesTo:
                type: object
                properties:
                  projectId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  briefId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  channel:
                    type: string
                    enum:
                      - compact-feed
                      - community-note
                  contentSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                required:
                  - projectId
                  - briefId
                  - artifactId
                  - versionId
                  - channel
                  - contentSha256
                additionalProperties: false
              kind:
                type: string
                enum:
                  - brand
                  - usage-rights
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
              outcome:
                type: string
                enum:
                  - no-objection-marked
                  - revision-needed
            required:
              - reviewId
              - reviewerRef
              - appliesTo
              - kind
              - source
              - outcome
            additionalProperties: false
          maxItems: 24
      required:
        - syntheticOnly
        - scope
        - variants
        - reviews
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            briefId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-social-distribution-readiness
          required:
            - projectId
            - briefId
            - intent
          additionalProperties: false
        variants:
          type: array
          items:
            type: object
            properties:
              ref:
                type: object
                properties:
                  projectId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  briefId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  channel:
                    type: string
                    enum:
                      - compact-feed
                      - community-note
                  contentSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                required:
                  - projectId
                  - briefId
                  - artifactId
                  - versionId
                  - channel
                  - contentSha256
                additionalProperties: false
              scalarCount:
                type: integer
                minimum: 1
                maximum: 2400
              checks:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      type: string
                      enum:
                        - brand
                        - usage-rights
                    state:
                      type: string
                      enum:
                        - missing-exact-review
                        - no-objection-declared
                        - revision-needed
                        - conflicting-reviews
                    matchedReviews:
                      type: array
                      items:
                        type: object
                        properties:
                          reviewId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          reviewerRef:
                            type: string
                            minLength: 1
                            maxLength: 100
                          appliesTo:
                            type: object
                            properties:
                              projectId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              briefId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              artifactId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              versionId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              channel:
                                type: string
                                enum:
                                  - compact-feed
                                  - community-note
                              contentSha256:
                                type: string
                                pattern: ^[a-f0-9]{64}$
                            required:
                              - projectId
                              - briefId
                              - artifactId
                              - versionId
                              - channel
                              - contentSha256
                            additionalProperties: false
                          kind:
                            type: string
                            enum:
                              - brand
                              - usage-rights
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
                          outcome:
                            type: string
                            enum:
                              - no-objection-marked
                              - revision-needed
                        required:
                          - reviewId
                          - reviewerRef
                          - appliesTo
                          - kind
                          - source
                          - outcome
                        additionalProperties: false
                      maxItems: 24
                  required:
                    - kind
                    - state
                    - matchedReviews
                  additionalProperties: false
                minItems: 2
                maxItems: 2
              excludedReviews:
                type: array
                items:
                  type: object
                  properties:
                    reviewId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    reason:
                      type: string
                      enum:
                        - noncurrent-variant
                        - author-is-reviewer
                  required:
                    - reviewId
                    - reason
                  additionalProperties: false
                maxItems: 24
              readiness:
                type: string
                enum:
                  - ready-for-human-distribution-review
                  - hold-for-review
              overBudget:
                type: boolean
            required:
              - ref
              - scalarCount
              - checks
              - excludedReviews
              - readiness
              - overBudget
            additionalProperties: false
          minItems: 1
          maxItems: 2
        notAuthorizedForDistribution:
          type: boolean
          const: true
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-variant-and-review-records
        validation:
          type: string
          const: matched-variant-digest-and-review-scope
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: review-authority-unverified
        recommendation:
          type: string
          const: review-variant-and-receipt-gaps
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - variants
        - notAuthorizedForDistribution
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S054 synthetic distribution review

Validate bounded synthetic variants and review fixtures and call prepareDistributionReview(input) in scripts/prepare.cjs.

Check content digest, channel budget and exact review records without issuing any approval.

Return a human review packet only. Never publish, schedule or contact providers.
