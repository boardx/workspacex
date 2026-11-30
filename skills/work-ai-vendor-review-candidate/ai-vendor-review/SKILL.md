---
name: ai-vendor-review
version: 0.1.0
capability_id: WX-WORK-S126
metadata:
  work:
    stableId: S126
    evalSuiteId: S126
    domain: Legal & Compliance
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S126-ai-vendor-review.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/claude-for-legal
        path: ai-governance-legal/skills/vendor-ai-review/SKILL.md
        commit: 4a6c651889c97cc9140580363c73e0eb17379c2b
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: evolsb/claude-legal-skill
        path: skill.md
        commit: bca0d2e9d5ec81298ddfbfde78fa4f38fb4589b0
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
            vendorRef:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - projectId
            - vendorRef
          additionalProperties: false
        fixturePolicy:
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
        criteria:
          type: array
          items:
            type: object
            properties:
              topic:
                type: string
                enum:
                  - training-use
                  - retention-window
                  - model-change-notice
                  - data-export
              expected:
                type: string
                enum:
                  - asserted-present
                  - asserted-absent
              expectedSource:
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
              - topic
              - expected
              - expectedSource
            additionalProperties: false
          minItems: 1
          maxItems: 4
        observations:
          type: array
          items:
            type: object
            properties:
              observationId:
                type: string
                minLength: 1
                maxLength: 100
              projectId:
                type: string
                minLength: 1
                maxLength: 100
              vendorRef:
                type: string
                minLength: 1
                maxLength: 100
              topic:
                type: string
                enum:
                  - training-use
                  - retention-window
                  - model-change-notice
                  - data-export
              declared:
                type: string
                enum:
                  - asserted-present
                  - asserted-absent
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
              - observationId
              - projectId
              - vendorRef
              - topic
              - declared
              - source
            additionalProperties: false
          maxItems: 30
      required:
        - syntheticOnly
        - scope
        - fixturePolicy
        - criteria
        - observations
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
            vendorRef:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - projectId
            - vendorRef
          additionalProperties: false
        fixturePolicy:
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
        findings:
          type: array
          items:
            type: object
            properties:
              topic:
                type: string
                enum:
                  - training-use
                  - retention-window
                  - model-change-notice
                  - data-export
              expected:
                type: string
                enum:
                  - asserted-present
                  - asserted-absent
              expectedSource:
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
              status:
                type: string
                enum:
                  - declared-match
                  - declared-deviation
                  - unknown
                  - conflicting-declarations
              exactObservations:
                type: array
                items:
                  type: object
                  properties:
                    observationId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    projectId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    vendorRef:
                      type: string
                      minLength: 1
                      maxLength: 100
                    topic:
                      type: string
                      enum:
                        - training-use
                        - retention-window
                        - model-change-notice
                        - data-export
                    declared:
                      type: string
                      enum:
                        - asserted-present
                        - asserted-absent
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
                    - observationId
                    - projectId
                    - vendorRef
                    - topic
                    - declared
                    - source
                  additionalProperties: false
                maxItems: 30
              mismatchedObservationIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 30
            required:
              - topic
              - expected
              - expectedSource
              - status
              - exactObservations
              - mismatchedObservationIds
            additionalProperties: false
          minItems: 1
          maxItems: 4
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: fixture-assertions-are-unverified
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: manual-document-review-needed
            - type: string
              const: vendor-approval-unassessed
        recommendation:
          type: string
          const: inspect-original-terms-and-reconcile-documentary-gaps
        validation:
          type: string
          const: checked-scope-source-and-declared-value
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - fixturePolicy
        - findings
        - assumptions
        - riskFlags
        - recommendation
        - validation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S126 synthetic AI vendor evidence review

Validate synthetic fixtures and call reviewVendorEvidence(input) in scripts/review.cjs.

Compare scoped document declarations against versioned fixture criteria.

Return documentary evidence observations only. Do not interpret agreements, approve vendors or contact outside parties.
