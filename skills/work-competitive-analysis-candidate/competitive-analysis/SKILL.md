---
name: competitive-analysis
version: 1.0.1
capability_id: WX-WORK-S008
metadata:
  work:
    stableId: S008
    evalSuiteId: S008
    domain: Shared
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S008-competitive-analysis.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        compatibility:
          type: string
          const: S008-synthetic-evidence-matrix-v1
        comparisonBasis:
          type: object
          properties:
            geography:
              type: string
              minLength: 1
              maxLength: 160
            segment:
              type: string
              minLength: 1
              maxLength: 160
            edition:
              type: string
              minLength: 1
              maxLength: 160
            asOf:
              type: string
              format: date
          required:
            - geography
            - segment
            - edition
            - asOf
          additionalProperties: false
        competitors:
          type: array
          items:
            type: object
            properties:
              competitorId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              tier:
                type: string
                enum:
                  - self
                  - direct
                  - indirect
                  - substitute
                  - non-consumption
                  - adjacent
            required:
              - competitorId
              - tier
            additionalProperties: false
          minItems: 2
          maxItems: 20
        capabilities:
          type: array
          items:
            type: object
            properties:
              featureId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              attributeClass:
                type: string
                enum:
                  - feature
                  - pricing
                  - integration
                  - compliance
                  - positioning
            required:
              - featureId
              - attributeClass
            additionalProperties: false
          minItems: 1
          maxItems: 20
        observations:
          type: array
          items:
            type: object
            properties:
              evidenceId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              competitorId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              featureId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              basis:
                type: object
                properties:
                  geography:
                    type: string
                    minLength: 1
                    maxLength: 160
                  segment:
                    type: string
                    minLength: 1
                    maxLength: 160
                  edition:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - geography
                  - segment
                  - edition
                additionalProperties: false
              observedAt:
                type: string
                format: date
              sourceClass:
                type: string
                enum:
                  - hands-on-test
                  - regulatory-filing
                  - third-party-review
                  - customer-reported
                  - vendor-claim
              position:
                type: string
                enum:
                  - yes
                  - partial
                  - no
                  - silent
              explicitUnsupported:
                type: boolean
              anchor:
                type: string
                pattern: ^section:[A-Za-z0-9_-]{1,80}$
            required:
              - evidenceId
              - competitorId
              - featureId
              - basis
              - observedAt
              - sourceClass
              - position
              - anchor
            additionalProperties: false
          maxItems: 100
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: landscape
        source:
          type: object
          properties:
            artifactId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - artifactId
            - versionId
            - sha256
          additionalProperties: false
      required:
        - compatibility
        - comparisonBasis
        - competitors
        - capabilities
        - observations
        - syntheticOnly
        - mode
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            mode:
              type: string
              const: landscape
            scope:
              type: string
              const: bounded-evidence-matrix
            status:
              type: string
              const: provisional
            comparisonBasis:
              type: object
              properties:
                geography:
                  type: string
                  minLength: 1
                  maxLength: 160
                segment:
                  type: string
                  minLength: 1
                  maxLength: 160
                edition:
                  type: string
                  minLength: 1
                  maxLength: 160
                asOf:
                  type: string
                  format: date
              required:
                - geography
                - segment
                - edition
                - asOf
              additionalProperties: false
            source:
              type: object
              properties:
                artifactId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
            matrix:
              type: array
              items:
                type: object
                properties:
                  competitorId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  featureId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  status:
                    type: string
                    enum:
                      - yes
                      - partial
                      - no
                      - unknown
                  evidenceIds:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,120}$
                    maxItems: 100
                  stale:
                    type: boolean
                  strongestSourceClass:
                    anyOf:
                      - type: string
                        enum:
                          - hands-on-test
                          - regulatory-filing
                          - third-party-review
                          - customer-reported
                          - vendor-claim
                      - type: "null"
                required:
                  - competitorId
                  - featureId
                  - status
                  - evidenceIds
                  - stale
                  - strongestSourceClass
                additionalProperties: false
              minItems: 2
              maxItems: 400
            unknowns:
              type: array
              items:
                type: object
                properties:
                  competitorId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  featureId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,120}$
                  evidenceNeeded:
                    type: string
                    enum:
                      - explicit-in-scope-observation
                      - resolve-conflicting-observations
                required:
                  - competitorId
                  - featureId
                  - evidenceNeeded
                additionalProperties: false
              maxItems: 400
            offScopeEvidenceIds:
              type: array
              items:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              maxItems: 100
          required:
            - ok
            - mode
            - scope
            - status
            - comparisonBasis
            - source
            - matrix
            - unknowns
            - offScopeEvidenceIds
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              const: SCHEMA_INVARIANT_VIOLATED
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S008 bounded competitive evidence matrix

Call matrix(input) in scripts/matrix.cjs for a structured synthetic comparison worksheet with explicit basis.

Distinguish fresh, stale, absent and conflicting observations. Exclude other market or edition evidence.

Provisional matrix only. No live research, publication, competitor ranking, or recommendation.
