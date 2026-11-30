---
name: seo-audit
version: 0.1.0
capability_id: WX-WORK-S047
metadata:
  work:
    stableId: S047
    evalSuiteId: S047
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S047-seo-audit.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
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
        scope:
          type: string
          const: offline-seo-metadata-review
        pages:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              title:
                anyOf:
                  - type: string
                    maxLength: 350
                  - type: "null"
              description:
                anyOf:
                  - type: string
                    maxLength: 350
                  - type: "null"
            required:
              - id
              - evidenceRef
              - title
              - description
            additionalProperties: false
          minItems: 1
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - pages
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        pages:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              title:
                type: object
                properties:
                  state:
                    type: string
                    enum:
                      - distinct
                      - duplicate
                      - observed-empty
                      - unknown
                  duplicates:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                    maxItems: 39
                required:
                  - state
                  - duplicates
                additionalProperties: false
              description:
                type: object
                properties:
                  state:
                    type: string
                    enum:
                      - distinct
                      - duplicate
                      - observed-empty
                      - unknown
                  duplicates:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                    maxItems: 39
                required:
                  - state
                  - duplicates
                additionalProperties: false
            required:
              - id
              - evidenceRef
              - title
              - description
            additionalProperties: false
          minItems: 1
          maxItems: 40
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - pages
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S047 offline SEO metadata coverage

Call audit(input) in scripts/audit.cjs with sourced synthetic page metadata observations.

Report duplicate metadata and distinguish observed empty from unavailable values.
