---
name: content-strategy
version: 0.1.0
capability_id: WX-WORK-S042
metadata:
  work:
    stableId: S042
    evalSuiteId: S042
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S042-content-strategy.md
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
          const: offline-editorial-coverage
        needs:
          type: array
          items:
            type: object
            properties:
              audience:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              stage:
                type: string
                enum:
                  - awareness
                  - consideration
                  - adoption
              topic:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              priority:
                type: string
                enum:
                  - high
                  - standard
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - audience
              - stage
              - topic
              - priority
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 40
        assets:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              audience:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              stage:
                type: string
                enum:
                  - awareness
                  - consideration
                  - adoption
              topic:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - audience
              - stage
              - topic
              - evidenceRef
            additionalProperties: false
          maxItems: 60
      required:
        - syntheticOnly
        - scope
        - needs
        - assets
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        findings:
          type: array
          items:
            type: object
            properties:
              audience:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              stage:
                type: string
                enum:
                  - awareness
                  - consideration
                  - adoption
              topic:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              priority:
                type: string
                enum:
                  - high
                  - standard
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              status:
                type: string
                enum:
                  - missing-demand-evidence
                  - gap
                  - unverified-asset
                  - covered
                  - overlap
              citedAssetIds:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 60
            required:
              - audience
              - stage
              - topic
              - priority
              - evidenceRef
              - status
              - citedAssetIds
            additionalProperties: false
          minItems: 1
          maxItems: 40
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S042 offline editorial coverage

Call coverage(input) in scripts/coverage.cjs to map synthetic editorial assets to audience, stage and topic needs.

Identify evidence gaps, unverified assets, and coverage overlap for human review.
