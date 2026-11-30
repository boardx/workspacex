---
name: continuous-improvement
version: 1.0.1
capability_id: WX-WORK-S156
metadata:
  work:
    stableId: S156
    evalSuiteId: S156
    domain: Operations
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S156-continuous-improvement.md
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
        mode:
          type: string
          const: review-pilot
        pilotId:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
        primary:
          type: object
          properties:
            direction:
              type: string
              enum:
                - higher-better
                - lower-better
            baseline:
              anyOf:
                - type: integer
                  minimum: -1000000000
                  maximum: 1000000000
                - type: "null"
            observed:
              anyOf:
                - type: integer
                  minimum: -1000000000
                  maximum: 1000000000
                - type: "null"
            sourceRef:
              type: string
              pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
          required:
            - direction
            - baseline
            - observed
            - sourceRef
          additionalProperties: false
        counter:
          anyOf:
            - type: object
              properties:
                direction:
                  type: string
                  enum:
                    - higher-better
                    - lower-better
                baseline:
                  anyOf:
                    - type: integer
                      minimum: -1000000000
                      maximum: 1000000000
                    - type: "null"
                observed:
                  anyOf:
                    - type: integer
                      minimum: -1000000000
                      maximum: 1000000000
                    - type: "null"
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
              required:
                - direction
                - baseline
                - observed
                - sourceRef
              additionalProperties: false
            - type: "null"
      required:
        - syntheticOnly
        - mode
        - pilotId
        - primary
        - counter
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        pilotId:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
        primary:
          type: object
          properties:
            sourceRef:
              type: string
              pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
            directionalDelta:
              anyOf:
                - type: integer
                  minimum: -2000000000
                  maximum: 2000000000
                - type: "null"
          required:
            - sourceRef
            - directionalDelta
          additionalProperties: false
        counter:
          anyOf:
            - type: object
              properties:
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9_-]{0,79}$
                directionalDelta:
                  anyOf:
                    - type: integer
                      minimum: -2000000000
                      maximum: 2000000000
                    - type: "null"
              required:
                - sourceRef
                - directionalDelta
              additionalProperties: false
            - type: "null"
        observation:
          type: string
          enum:
            - insufficient-data
            - counter-metric-worse
            - primary-not-improved
            - review-checks-met
        meetsStandardizeIf:
          type:
            - boolean
            - string
          enum:
            - false
            - cannot-assess
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - pilotId
        - primary
        - counter
        - observation
        - meetsStandardizeIf
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S156 offline pilot countermetric review

Call review(input) in scripts/review.cjs comparing synthetic paired baseline and pilot measures.

Keep missing observations unknown and report countermetric deterioration before human review.
