---
name: programmatic-seo
version: 0.1.0
capability_id: WX-WORK-S049
metadata:
  work:
    stableId: S049
    evalSuiteId: S049
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S049-programmatic-seo.md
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
          const: offline-page-candidates
        prefix:
          type: string
          maxLength: 40
          pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
        categories:
          type: array
          items:
            type: object
            properties:
              slug:
                type: string
                maxLength: 40
                pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - slug
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 8
        locations:
          type: array
          items:
            type: object
            properties:
              slug:
                type: string
                maxLength: 40
                pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - slug
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 8
        excludedPairs:
          type: array
          items:
            type: object
            properties:
              category:
                type: string
                maxLength: 40
                pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
              location:
                type: string
                maxLength: 40
                pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
            required:
              - category
              - location
            additionalProperties: false
          maxItems: 64
        occupiedPaths:
          type: array
          items:
            type: string
            maxLength: 130
            pattern: ^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*$
          maxItems: 64
      required:
        - syntheticOnly
        - scope
        - prefix
        - categories
        - locations
        - excludedPairs
        - occupiedPaths
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        candidates:
          type: array
          items:
            type: object
            properties:
              category:
                type: string
                maxLength: 40
                pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
              location:
                type: string
                maxLength: 40
                pattern: ^[a-z0-9]+(?:-[a-z0-9]+)*$
              path:
                type: string
                maxLength: 130
                pattern: ^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*$
              evidenceRefs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 2
              state:
                type: string
                enum:
                  - excluded
                  - path-occupied
                  - missing-evidence
                  - ready-for-review
            required:
              - category
              - location
              - path
              - evidenceRefs
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 64
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - candidates
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S049 offline page candidate matrix

Call matrix(input) in scripts/matrix.cjs to build a bounded synthetic category-location grid.

Distinguish explicit exclusions, existing paths and missing evidence before human review.
