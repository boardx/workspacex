---
name: sitemap-optimization
version: 0.1.0
capability_id: WX-WORK-S051
metadata:
  work:
    stableId: S051
    evalSuiteId: S051
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S051-sitemap-optimization.md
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
          const: offline-sitemap-review
        pages:
          type: array
          items:
            type: object
            properties:
              path:
                type: string
                minLength: 1
                maxLength: 180
                pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
              canonicalPath:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 180
                    pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
                  - type: "null"
              status:
                anyOf:
                  - type: integer
                    minimum: 100
                    maximum: 599
                  - type: "null"
              indexable:
                type:
                  - boolean
                  - "null"
            required:
              - path
              - canonicalPath
              - status
              - indexable
            additionalProperties: false
          minItems: 1
          maxItems: 40
        sitemapPaths:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 180
            pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
          maxItems: 80
      required:
        - syntheticOnly
        - scope
        - pages
        - sitemapPaths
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
              path:
                type: string
                minLength: 1
                maxLength: 180
                pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
              listed:
                type: boolean
              state:
                type: string
                enum:
                  - eligible
                  - excluded-status
                  - excluded-canonical
                  - excluded-indexability
                  - incomplete
            required:
              - path
              - listed
              - state
            additionalProperties: false
          minItems: 1
          maxItems: 40
        eligibleMissing:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 180
            pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
          maxItems: 40
        knownInvalidListed:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 180
            pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
          maxItems: 40
        undocumentedListed:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 180
            pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
          maxItems: 80
        duplicateListed:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 180
            pattern: ^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$
          maxItems: 80
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - pages
        - eligibleMissing
        - knownInvalidListed
        - undocumentedListed
        - duplicateListed
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S051 offline sitemap review

Call review(input) in scripts/review.cjs to compare declared synthetic page properties and sitemap entries.

Distinguish known exclusions, omissions, duplicate declarations and observations that are still incomplete.
