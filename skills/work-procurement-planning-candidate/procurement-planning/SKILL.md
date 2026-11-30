---
name: procurement-planning
version: 0.1.0
capability_id: WX-WORK-S152
metadata:
  work:
    stableId: S152
    evalSuiteId: S152
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S152-procurement-planning.md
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
            siteId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-procurement-coverage
          required:
            - projectId
            - siteId
            - intent
          additionalProperties: false
        sources:
          type: object
          properties:
            needs:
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
            commitments:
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
            planningPolicy:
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
            - needs
            - commitments
            - planningPolicy
          additionalProperties: false
        commitmentCoverage:
          type: string
          enum:
            - complete
            - unknown
        needs:
          type: array
          items:
            type: object
            properties:
              needId:
                type: string
                minLength: 1
                maxLength: 100
              sku:
                type: string
                minLength: 1
                maxLength: 100
              unit:
                type: string
                minLength: 1
                maxLength: 100
              neededBy:
                type: integer
                minimum: 1
                maximum: 90
              quantity:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
            required:
              - needId
              - sku
              - unit
              - neededBy
              - quantity
            additionalProperties: false
          minItems: 1
          maxItems: 60
        commitments:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
                minLength: 1
                maxLength: 100
              sku:
                type: string
                minLength: 1
                maxLength: 100
              unit:
                type: string
                minLength: 1
                maxLength: 100
              availableOn:
                type: integer
                minimum: 1
                maximum: 90
              quantity:
                type: integer
                minimum: 0
                maximum: 1000000
              state:
                type: string
                enum:
                  - committed
                  - proposed
            required:
              - commitmentId
              - sku
              - unit
              - availableOn
              - quantity
              - state
            additionalProperties: false
          maxItems: 60
        policy:
          type: array
          items:
            type: object
            properties:
              sku:
                type: string
                minLength: 1
                maxLength: 100
              unit:
                type: string
                minLength: 1
                maxLength: 100
              reviewLeadDays:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 90
                  - type: "null"
            required:
              - sku
              - unit
              - reviewLeadDays
            additionalProperties: false
          maxItems: 60
      required:
        - syntheticOnly
        - scope
        - sources
        - commitmentCoverage
        - needs
        - commitments
        - policy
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
            siteId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-procurement-coverage
          required:
            - projectId
            - siteId
            - intent
          additionalProperties: false
        sources:
          type: object
          properties:
            needs:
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
            commitments:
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
            planningPolicy:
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
            - needs
            - commitments
            - planningPolicy
          additionalProperties: false
        lines:
          type: array
          items:
            type: object
            properties:
              needId:
                type: string
                minLength: 1
                maxLength: 100
              sku:
                type: string
                minLength: 1
                maxLength: 100
              unit:
                type: string
                minLength: 1
                maxLength: 100
              neededBy:
                type: integer
                minimum: 1
                maximum: 90
              quantity:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              allocations:
                type: array
                items:
                  type: object
                  properties:
                    commitmentId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    quantity:
                      type: integer
                      minimum: 0
                      maximum: 1000000
                  required:
                    - commitmentId
                    - quantity
                  additionalProperties: false
                maxItems: 60
              uncoveredQuantity:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 1000000
                  - type: "null"
              reviewByDay:
                anyOf:
                  - type: integer
                    minimum: -89
                    maximum: 90
                  - type: "null"
              finding:
                type: string
                enum:
                  - covered-by-commitments
                  - uncovered-for-review
                  - insufficient-evidence
              unknowns:
                type: array
                items:
                  type: string
                  enum:
                    - need-quantity-unknown
                    - earlier-need-unresolved
                    - commitment-coverage-unknown
                    - lead-time-unknown
                maxItems: 4
            required:
              - needId
              - sku
              - unit
              - neededBy
              - quantity
              - allocations
              - uncoveredQuantity
              - reviewByDay
              - finding
              - unknowns
            additionalProperties: false
          minItems: 1
          maxItems: 60
        excludedProposedCommitmentIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          maxItems: 60
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: need-quantity-already-net-of-stock
            - type: string
              const: allocate-earliest-due-first
        validation:
          type: string
          const: matched-sku-and-unit-before-allocation
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: source-authority-unverified
        recommendedAction:
          type: string
          const: review-evidence-and-uncovered-needs
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - sources
        - lines
        - excludedProposedCommitmentIds
        - assumptions
        - validation
        - riskFlags
        - recommendedAction
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S152 synthetic procurement coverage review

Validate the bounded synthetic fixture and call prepareProcurement(input) in scripts/prepare.cjs.

Allocate only committed supply by declared need date and preserve unknown gaps.

The draft does not execute purchasing, reserve stock or contact suppliers.
