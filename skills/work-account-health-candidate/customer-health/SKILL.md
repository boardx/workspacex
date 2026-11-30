---
name: customer-health
version: 1.0.1
capability_id: WX-WORK-S035
metadata:
  work:
    stableId: S035
    evalSuiteId: S035
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S035-customer-health.md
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
        accountId:
          type: string
          minLength: 1
          maxLength: 100
        engagement:
          anyOf:
            - type: object
              properties:
                accountId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sourceRef:
                  type: string
                  minLength: 1
                  maxLength: 100
                current:
                  type: integer
                  minimum: 0
                  maximum: 10000
                comparison:
                  type: integer
                  minimum: 0
                  maximum: 10000
              required:
                - accountId
                - sourceRef
                - current
                - comparison
              additionalProperties: false
            - type: "null"
        milestones:
          anyOf:
            - type: object
              properties:
                accountId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sourceRef:
                  type: string
                  minLength: 1
                  maxLength: 100
                assessed:
                  type: integer
                  minimum: 0
                  maximum: 10000
                overdue:
                  type: integer
                  minimum: 0
                  maximum: 10000
              required:
                - accountId
                - sourceRef
                - assessed
                - overdue
              additionalProperties: false
            - type: "null"
        support:
          anyOf:
            - type: object
              properties:
                accountId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sourceRef:
                  type: string
                  minLength: 1
                  maxLength: 100
                openPriorityOne:
                  type: integer
                  minimum: 0
                  maximum: 10000
                openEscalations:
                  type: integer
                  minimum: 0
                  maximum: 10000
                openPastSla:
                  type: integer
                  minimum: 0
                  maximum: 10000
              required:
                - accountId
                - sourceRef
                - openPriorityOne
                - openEscalations
                - openPastSla
              additionalProperties: false
            - type: "null"
      required:
        - syntheticOnly
        - accountId
        - engagement
        - milestones
        - support
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        accountId:
          type: string
          minLength: 1
          maxLength: 100
        dimensions:
          type: array
          items:
            type: object
            properties:
              dimension:
                type: string
                enum:
                  - support
                  - value
                  - engagement
              color:
                type: string
                enum:
                  - red
                  - amber
                  - green
                  - not-visible
              sourceRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              lowBase:
                type: boolean
            required:
              - dimension
              - color
              - sourceRef
              - lowBase
            additionalProperties: false
          minItems: 3
          maxItems: 3
        overall:
          type: string
          enum:
            - red
            - amber
            - green
            - insufficient-evidence
        drivers:
          type: array
          items:
            type: string
            enum:
              - support
              - value
              - engagement
          maxItems: 2
        evidenceThin:
          type: boolean
        validation:
          type: string
          const: checked-evidence-scope-and-ordered-health-rules
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-adopted-account-aggregate-input
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: review-only-partial-dimensions
        recommendation:
          type: string
          const: review-current-evidence-and-missing-dimensions
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - accountId
        - dimensions
        - overall
        - drivers
        - evidenceThin
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S035 synthetic account health review

Validate synthetic records and call reviewAccountHealth(input) in scripts/review.cjs.

Check engagement, milestone and support evidence separately before applying the ordered health rules.

Return a review worksheet. Do not route, assign or contact organizations or write CRM.
