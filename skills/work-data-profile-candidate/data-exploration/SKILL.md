---
name: data-exploration
version: 1.0.1
capability_id: WX-WORK-S157
metadata:
  work:
    stableId: S157
    evalSuiteId: S157
    domain: Data
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S157-data-exploration.md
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
        mode:
          type: string
          const: profile
        source:
          type: object
          properties:
            datasetId:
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
          required:
            - datasetId
            - versionId
            - sha256
          additionalProperties: false
        basis:
          type: string
          enum:
            - full
            - sample
        rowCount:
          type: integer
          minimum: 1
          maximum: 400
        grainKeys:
          type: array
          items:
            anyOf:
              - type: integer
                minimum: 0
                maximum: 1000000000
              - type: "null"
          minItems: 1
          maxItems: 400
        metrics:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
                minLength: 1
                maxLength: 100
              values:
                type: array
                items:
                  anyOf:
                    - type: number
                      minimum: -1000000000000
                      maximum: 1000000000000
                    - type: "null"
                minItems: 1
                maxItems: 400
            required:
              - name
              - values
            additionalProperties: false
          minItems: 1
          maxItems: 8
      required:
        - syntheticOnly
        - mode
        - source
        - basis
        - rowCount
        - grainKeys
        - metrics
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        source:
          type: object
          properties:
            datasetId:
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
          required:
            - datasetId
            - versionId
            - sha256
          additionalProperties: false
        basis:
          type: string
          enum:
            - full
            - sample
        rowCount:
          type: integer
          minimum: 1
          maximum: 400
        grain:
          type: object
          properties:
            status:
              type: string
              enum:
                - verified
                - refuted
                - unverified
            reason:
              type: string
              enum:
                - full-no-repeats
                - duplicate-observed
                - missing-key
                - sample-only
            duplicateRowCount:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 400
                - type: "null"
          required:
            - status
            - reason
            - duplicateRowCount
          additionalProperties: false
        columns:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
                minLength: 1
                maxLength: 100
              basis:
                type: string
                enum:
                  - full
                  - sample
              status:
                type: string
                enum:
                  - profiled
                  - suppressed-small-cell
              numeric:
                anyOf:
                  - type: object
                    properties:
                      missingCount:
                        anyOf:
                          - type: integer
                            minimum: 0
                            maximum: 400
                          - type: "null"
                      zeroCount:
                        anyOf:
                          - type: integer
                            minimum: 0
                            maximum: 400
                          - type: "null"
                      negativeCount:
                        anyOf:
                          - type: integer
                            minimum: 0
                            maximum: 400
                          - type: "null"
                      p1:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                      p5:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                      p25:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                      p50:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                      p75:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                      p95:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                      p99:
                        type: number
                        minimum: -1000000000000
                        maximum: 1000000000000
                    required:
                      - missingCount
                      - zeroCount
                      - negativeCount
                      - p1
                      - p5
                      - p25
                      - p50
                      - p75
                      - p95
                      - p99
                    additionalProperties: false
                  - type: "null"
            required:
              - name
              - basis
              - status
              - numeric
            additionalProperties: false
          minItems: 1
          maxItems: 8
        validation:
          type: string
          const: checked-row-alignment-grain-and-bounded-metrics
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-numeric-snapshot-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: exploratory-descriptive-only
        recommendation:
          type: string
          const: review-missingness-and-grain-before-aggregation
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - source
        - basis
        - rowCount
        - grain
        - columns
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S157 synthetic descriptive profile

Validate synthetic records and call reviewDataProfile(input) in scripts/review.cjs.

Report aggregate numeric quality and disclose unverified grain for a sample.

Return aggregate diagnostics only, skipping small cells. Do not make causal or inferential findings.
