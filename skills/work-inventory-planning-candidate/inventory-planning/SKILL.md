---
name: inventory-planning
version: 0.1.0
capability_id: WX-WORK-S151
metadata:
  work:
    stableId: S151
    evalSuiteId: S151
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S151-inventory-planning.md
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
            locationId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-stock-coverage
          required:
            - projectId
            - locationId
            - intent
          additionalProperties: false
        horizonDays:
          type: integer
          minimum: 1
          maximum: 31
        items:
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
              stock:
                type: object
                properties:
                  onHand:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000
                      - type: "null"
                  reserved:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 1000000
                      - type: "null"
                  evidence:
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
                  - onHand
                  - reserved
                  - evidence
                additionalProperties: false
              planEvidence:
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
              demand:
                type: array
                items:
                  type: object
                  properties:
                    day:
                      type: integer
                      minimum: 1
                      maximum: 31
                    units:
                      anyOf:
                        - type: integer
                          minimum: 0
                          maximum: 1000000
                        - type: "null"
                  required:
                    - day
                    - units
                  additionalProperties: false
                maxItems: 31
              receipts:
                type: array
                items:
                  type: object
                  properties:
                    receiptId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    day:
                      type: integer
                      minimum: 1
                      maximum: 31
                    units:
                      type: integer
                      minimum: 0
                      maximum: 1000000
                    state:
                      type: string
                      enum:
                        - confirmed
                        - proposed
                  required:
                    - receiptId
                    - day
                    - units
                    - state
                  additionalProperties: false
                maxItems: 50
            required:
              - sku
              - unit
              - stock
              - planEvidence
              - demand
              - receipts
            additionalProperties: false
          minItems: 1
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - horizonDays
        - items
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
            locationId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-stock-coverage
          required:
            - projectId
            - locationId
            - intent
          additionalProperties: false
        horizonDays:
          type: integer
          minimum: 1
          maximum: 31
        items:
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
              stockEvidence:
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
              planEvidence:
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
              openingAvailable:
                anyOf:
                  - type: integer
                  - type: "null"
              days:
                type: array
                items:
                  type: object
                  properties:
                    day:
                      type: integer
                      minimum: 1
                      maximum: 31
                    demand:
                      anyOf:
                        - type: integer
                          minimum: 0
                          maximum: 1000000
                        - type: "null"
                    confirmedReceipts:
                      type: integer
                      minimum: 0
                    proposedReceiptsExcluded:
                      type: integer
                      minimum: 0
                    projectedClosing:
                      anyOf:
                        - type: integer
                        - type: "null"
                  required:
                    - day
                    - demand
                    - confirmedReceipts
                    - proposedReceiptsExcluded
                    - projectedClosing
                  additionalProperties: false
                minItems: 1
                maxItems: 31
              firstKnownShortfallDay:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 31
                  - type: "null"
              firstUnknownDay:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 31
                  - type: "null"
              finding:
                type: string
                enum:
                  - known-shortfall
                  - insufficient-evidence
                  - covered-in-fixture
              proposedAction:
                type: string
                enum:
                  - review-shortfall
                  - request-missing-stock-or-demand
                  - review-coverage
            required:
              - sku
              - unit
              - stockEvidence
              - planEvidence
              - openingAvailable
              - days
              - firstKnownShortfallDay
              - firstUnknownDay
              - finding
              - proposedAction
            additionalProperties: false
          minItems: 1
          maxItems: 40
        validation:
          type: string
          const: matched-sku-closed-day-bounds
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: confirmed-arrival-before-same-day-demand
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: forecast-is-declared
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - horizonDays
        - items
        - validation
        - assumptions
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S151 synthetic stock coverage

Validate the bounded synthetic fixture, then call projectInventory(input) in scripts/project.cjs.

Show confirmed receipts, unknown balances and the first known shortfall.

This draft is for human review and does not execute purchasing or stock changes.
