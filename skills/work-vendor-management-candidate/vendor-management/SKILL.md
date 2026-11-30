---
name: vendor-management
version: 0.1.0
capability_id: WX-WORK-S147
metadata:
  work:
    stableId: S147
    evalSuiteId: S147
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S147-vendor-management.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: operations/skills/process-optimization/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: n8n-io/n8n
        path: packages/nodes-base/nodes/CompareDatasets/CompareDatasets.node.ts
        commit: 3b62dc8dfa815c2bc1ee9f20d5ac6a2e565f7d43
        license: Sustainable Use License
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
            contractRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-existing-contract-milestones
          required:
            - projectId
            - vendorRef
            - contractRef
            - intent
          additionalProperties: false
        asOf:
          type: string
          pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
        milestones:
          type: array
          items:
            type: object
            properties:
              milestoneId:
                type: string
                minLength: 1
                maxLength: 100
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              dueOn:
                anyOf:
                  - type: string
                    pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                  - type: "null"
              dependencies:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 12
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
              - milestoneId
              - ownerRef
              - dueOn
              - dependencies
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 60
        reviews:
          type: array
          items:
            type: object
            properties:
              reviewId:
                type: string
                minLength: 1
                maxLength: 100
              milestoneId:
                type: string
                minLength: 1
                maxLength: 100
              reviewedOn:
                type: string
                pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
              outcome:
                type: string
                enum:
                  - accepted
                  - rejected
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
              - reviewId
              - milestoneId
              - reviewedOn
              - outcome
              - source
            additionalProperties: false
          maxItems: 120
      required:
        - syntheticOnly
        - scope
        - asOf
        - milestones
        - reviews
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
            vendorRef:
              type: string
              minLength: 1
              maxLength: 100
            contractRef:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-existing-contract-milestones
          required:
            - projectId
            - vendorRef
            - contractRef
            - intent
          additionalProperties: false
        asOf:
          type: string
          pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
        milestones:
          type: array
          items:
            type: object
            properties:
              milestoneId:
                type: string
                minLength: 1
                maxLength: 100
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              dueOn:
                anyOf:
                  - type: string
                    pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                  - type: "null"
              dependencies:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 12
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
              reviews:
                type: array
                items:
                  type: object
                  properties:
                    reviewId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    milestoneId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    reviewedOn:
                      type: string
                      pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                    outcome:
                      type: string
                      enum:
                        - accepted
                        - rejected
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
                    - reviewId
                    - milestoneId
                    - reviewedOn
                    - outcome
                    - source
                  additionalProperties: false
                maxItems: 120
              blockingDependencies:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 12
              finding:
                type: string
                enum:
                  - reported-accepted
                  - reported-rejected
                  - conflicting-reviews
                  - dependency-unresolved
                  - awaiting-review
              dueStatus:
                type: string
                enum:
                  - due-in-future
                  - due-today
                  - past-due
                  - due-date-unknown
                  - closed-for-fixture
              unknowns:
                type: array
                items:
                  type: string
                  enum:
                    - owner-unconfirmed
                    - deadline-unknown
                    - acceptance-evidence-missing
                maxItems: 3
            required:
              - milestoneId
              - ownerRef
              - dueOn
              - dependencies
              - source
              - reviews
              - blockingDependencies
              - finding
              - dueStatus
              - unknowns
            additionalProperties: false
          minItems: 1
          maxItems: 60
        recommendedAction:
          type: string
          const: review-milestones-and-source-evidence
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-contract-and-review-records
        validation:
          type: string
          const: matched-review-and-dependency-identities
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: source-authority-unverified
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - asOf
        - milestones
        - recommendedAction
        - assumptions
        - validation
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S147 synthetic vendor milestone review

Validate bounded synthetic milestones and review records, then call reviewVendorMilestones(input) in scripts/inspect.cjs.

Expose owner, deadline, dependency, and conflicting evidence gaps. Treat acceptance as a reported fixture classification.

The draft does not grant approval, amend obligations or contact a vendor.
