---
name: prospecting
version: 1.0.1
capability_id: WX-WORK-S024
metadata:
  work:
    stableId: S024
    evalSuiteId: S024
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S024-prospecting.md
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
        criteria:
          type: object
          properties:
            sector:
              type: string
              enum:
                - manufacturing
                - software
                - services
            region:
              type: string
              enum:
                - east
                - west
                - central
          required:
            - sector
            - region
          additionalProperties: false
        rows:
          type: array
          items:
            type: object
            properties:
              rowRef:
                type: string
                minLength: 1
                maxLength: 100
              domain:
                type: string
                maxLength: 100
                pattern: ^[a-z0-9][a-z0-9.-]*\.example$
              sector:
                anyOf:
                  - type: string
                    enum:
                      - manufacturing
                      - software
                      - services
                  - type: "null"
              region:
                anyOf:
                  - type: string
                    enum:
                      - east
                      - west
                      - central
                  - type: "null"
              suppression:
                type: string
                enum:
                  - clear
                  - do-not-contact
                  - existing-customer
                  - competitor
                  - restricted-industry
                  - unchecked
            required:
              - rowRef
              - domain
              - sector
              - region
              - suppression
            additionalProperties: false
          maxItems: 40
      required:
        - syntheticOnly
        - criteria
        - rows
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        criteria:
          type: object
          properties:
            sector:
              type: string
              enum:
                - manufacturing
                - software
                - services
            region:
              type: string
              enum:
                - east
                - west
                - central
          required:
            - sector
            - region
          additionalProperties: false
        companies:
          type: array
          items:
            type: object
            properties:
              domain:
                type: string
                maxLength: 100
                pattern: ^[a-z0-9][a-z0-9.-]*\.example$
              sourceRowRefs:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                minItems: 1
                maxItems: 40
              sector:
                anyOf:
                  - type: string
                    enum:
                      - manufacturing
                      - software
                      - services
                  - type: "null"
              region:
                anyOf:
                  - type: string
                    enum:
                      - east
                      - west
                      - central
                  - type: "null"
              suppression:
                type: array
                items:
                  type: string
                  enum:
                    - clear
                    - do-not-contact
                    - existing-customer
                    - competitor
                    - restricted-industry
                    - unchecked
                minItems: 1
                maxItems: 6
              status:
                type: string
                enum:
                  - review-candidate
                  - suppressed
                  - criteria-mismatch
                  - coverage-gap
                  - conflicting-evidence
            required:
              - domain
              - sourceRowRefs
              - sector
              - region
              - suppression
              - status
            additionalProperties: false
          maxItems: 40
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-company-records-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: proposed-review-only
        validation:
          type: string
          const: matched-company-criteria-and-checked-suppression
        recommendation:
          type: string
          const: review-coverage-gaps-with-authorized-records
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - criteria
        - companies
        - assumptions
        - riskFlags
        - validation
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S024 synthetic company candidate review

Validate synthetic records and call reviewProspectScreen(input) in scripts/review.cjs.

Consolidate same-domain records and check suppression before review.

Return a review worksheet. Do not route, assign or contact organizations or write CRM.
