---
name: data-validation
version: 1.0.1
capability_id: WX-WORK-S158
metadata:
  work:
    stableId: S158
    evalSuiteId: S158
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S158-data-validation.md
        commit: cc982b5d4edec83a0e8209a6eda9fd1a874eff5c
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
        datasets:
          type: array
          items:
            type: object
            properties:
              datasetId:
                type: string
                minLength: 1
                maxLength: 100
              primaryKey:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                minItems: 1
                maxItems: 10
              requiredColumns:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 30
              inlineRows:
                type: array
                items:
                  type: object
                  additionalProperties:
                    anyOf:
                      - type: string
                        maxLength: 200
                      - type: number
                      - type: boolean
                      - type: "null"
                maxItems: 5000
            required:
              - datasetId
              - primaryKey
              - requiredColumns
              - inlineRows
            additionalProperties: false
          minItems: 1
          maxItems: 20
      required:
        - syntheticOnly
        - datasets
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        gate:
          type: string
          enum:
            - pass
            - block
        datasets:
          type: array
          items:
            type: object
            properties:
              datasetId:
                type: string
              rowCount:
                type: integer
                minimum: 0
              snapshotSha256:
                type: string
                pattern: ^[a-f0-9]{64}$
              rules:
                type: array
                items:
                  type: object
                  properties:
                    rule:
                      type: string
                      enum:
                        - required-value
                        - primary-key
                    column:
                      type:
                        - string
                        - "null"
                    failureCount:
                      type: integer
                      minimum: 0
                    sampleRows:
                      type: array
                      items:
                        type: integer
                        exclusiveMinimum: 0
                      maxItems: 50
                  required:
                    - rule
                    - column
                    - failureCount
                    - sampleRows
                  additionalProperties: false
            required:
              - datasetId
              - rowCount
              - snapshotSha256
              - rules
            additionalProperties: false
      required:
        - gate
        - datasets
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S158 synthetic inline-row validation candidate

Validate inputs with the declared schema, then call validate(request) from scripts/validate.cjs.

Apply required-cell and composite primary-key checks. Report 1-based row numbers and count every failure; cap samples at 50 per rule.

Treat an empty dataset as blocked. Returned pass covers only the two supported checks.

Scope is synthetic inline rows. File authorization, profile-specific rules, calculation, reconciliation and full S158 qualification remain pending.
