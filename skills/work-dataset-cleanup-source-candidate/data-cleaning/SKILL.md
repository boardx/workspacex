---
name: data-cleaning
version: 0.2.0
capability_id: WX-WORK-S159
metadata:
  work:
    stableId: S159
    evalSuiteId: S159
    domain: Data
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S159-data-cleaning.md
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
        dataset:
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
        ruleset:
          type: object
          properties:
            rulesetId:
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
            - rulesetId
            - versionId
            - sha256
          additionalProperties: false
        rules:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  column:
                    type: string
                    minLength: 1
                    maxLength: 100
                  operation:
                    type: string
                    const: trim-text
                required:
                  - column
                  - operation
                additionalProperties: false
              - type: object
                properties:
                  column:
                    type: string
                    minLength: 1
                    maxLength: 100
                  operation:
                    type: string
                    const: exact-integer-unit-conversion
                  unit:
                    type: string
                    enum:
                      - meters-to-millimeters
                      - seconds-to-milliseconds
                      - kilograms-to-grams
                required:
                  - column
                  - operation
                  - unit
                additionalProperties: false
          minItems: 1
          maxItems: 8
        rows:
          type: array
          items:
            type: object
            properties:
              rowId:
                type: string
                minLength: 1
                maxLength: 100
              cells:
                type: array
                items:
                  type: object
                  properties:
                    column:
                      type: string
                      minLength: 1
                      maxLength: 100
                    value:
                      anyOf:
                        - anyOf:
                            - type: string
                              maxLength: 150
                            - type: number
                              minimum: -9007199254740991
                              maximum: 9007199254740991
                        - type: "null"
                  required:
                    - column
                    - value
                  additionalProperties: false
                minItems: 1
                maxItems: 8
            required:
              - rowId
              - cells
            additionalProperties: false
          minItems: 1
          maxItems: 40
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            dataset:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            ruleset:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - dataset
            - ruleset
          additionalProperties: false
      required:
        - syntheticOnly
        - dataset
        - ruleset
        - rules
        - rows
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: dataset-cleanup-preview
        dataset:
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
        ruleset:
          type: object
          properties:
            rulesetId:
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
            - rulesetId
            - versionId
            - sha256
          additionalProperties: false
        rows:
          type: array
          items:
            type: object
            properties:
              rowId:
                type: string
                minLength: 1
                maxLength: 100
              cells:
                type: array
                items:
                  type: object
                  properties:
                    column:
                      type: string
                      minLength: 1
                      maxLength: 100
                    original:
                      anyOf:
                        - anyOf:
                            - type: string
                              maxLength: 150
                            - type: number
                              minimum: -9007199254740991
                              maximum: 9007199254740991
                        - type: "null"
                    proposed:
                      anyOf:
                        - type: string
                          maxLength: 150
                        - type: "null"
                    operation:
                      type: string
                      enum:
                        - trim-text
                        - exact-integer-unit-conversion
                    unit:
                      type: string
                      enum:
                        - meters-to-millimeters
                        - seconds-to-milliseconds
                        - kilograms-to-grams
                    state:
                      type: string
                      enum:
                        - unchanged
                        - transformed
                        - missing
                        - rejected
                    reason:
                      type: string
                      enum:
                        - explicit-null
                        - blank-text
                        - expected-text
                        - expected-canonical-integer
                  required:
                    - column
                    - original
                    - proposed
                    - operation
                    - state
                  additionalProperties: false
                minItems: 1
                maxItems: 8
            required:
              - rowId
              - cells
            additionalProperties: false
          minItems: 1
          maxItems: 40
        counts:
          type: object
          properties:
            unchanged:
              type: integer
              minimum: 0
            transformed:
              type: integer
              minimum: 0
            missing:
              type: integer
              minimum: 0
            rejected:
              type: integer
              minimum: 0
          required:
            - unchanged
            - transformed
            - missing
            - rejected
          additionalProperties: false
        requiresHumanReview:
          type: boolean
          const: true
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            dataset:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            ruleset:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - dataset
            - ruleset
          additionalProperties: false
      required:
        - scope
        - dataset
        - ruleset
        - rows
        - counts
        - requiresHumanReview
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S159 non-destructive cleanup preview

The worker supplies the authorized current source dataset and ruleset to scripts/preview.cjs.

Retain original cells and source coordinates. Treat missing values and rejected types distinctly.
