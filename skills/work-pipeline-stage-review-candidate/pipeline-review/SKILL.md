---
name: pipeline-review
version: 1.0.1
capability_id: WX-WORK-S030
metadata:
  work:
    stableId: S030
    evalSuiteId: S030
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S030-pipeline-review.md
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
        asOf:
          type: string
          pattern: ^\d{4}-\d{2}-\d{2}$
        evidenceFreshDays:
          type: integer
          minimum: 1
          maximum: 365
        stages:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              exitCriteria:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                maxItems: 20
            required:
              - id
              - exitCriteria
            additionalProperties: false
          minItems: 1
          maxItems: 20
        opportunities:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              startStage:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  - type: "null"
              currentStage:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              observations:
                type: array
                items:
                  type: object
                  properties:
                    criterionId:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                    valuePresent:
                      type: boolean
                    evidence:
                      type: object
                      properties:
                        ref:
                          type: string
                          minLength: 1
                          maxLength: 120
                          pattern: \S
                        date:
                          type: string
                          pattern: ^\d{4}-\d{2}-\d{2}$
                      required:
                        - ref
                        - date
                      additionalProperties: false
                  required:
                    - criterionId
                    - valuePresent
                  additionalProperties: false
                maxItems: 100
            required:
              - id
              - startStage
              - currentStage
              - observations
            additionalProperties: false
          maxItems: 100
      required:
        - syntheticOnly
        - asOf
        - stages
        - opportunities
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-stage-evidence
        opportunities:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              startStage:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  - type: "null"
              currentStage:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              movement:
                type: string
                enum:
                  - advancing
                  - steady
                  - stalled
                  - regressed
                  - insufficient-data
              movementBasis:
                type: string
                enum:
                  - confirmed-exit
                  - stage-unchanged
                  - stage-claim-unsupported
                  - stage-receded
                  - start-stage-unknown
              criteria:
                type: array
                items:
                  type: object
                  properties:
                    stageId:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                    criterionId:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                    state:
                      type: string
                      enum:
                        - confirmed
                        - assumed
                        - unknown
                    evidenceRef:
                      anyOf:
                        - type: string
                          minLength: 1
                          maxLength: 120
                          pattern: \S
                        - type: "null"
                  required:
                    - stageId
                    - criterionId
                    - state
                    - evidenceRef
                  additionalProperties: false
                maxItems: 400
              evidenceGap:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                maxItems: 400
            required:
              - id
              - startStage
              - currentStage
              - movement
              - movementBasis
              - criteria
              - evidenceGap
            additionalProperties: false
          maxItems: 100
        evidenceAuthority:
          type: string
          const: fixture-declared
      required:
        - mode
        - opportunities
        - evidenceAuthority
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S030 synthetic stage evidence review

Validate the structured synthetic fixture and call review(input) in scripts/review.cjs.

Compare fixture stage transitions against dated evidence for departed stages. List earlier-stage requirements still missing evidence.

Evidence is caller-declared synthetic data. This slice does not calculate sales forecasts, infer risk or stage changes, contact anyone, or access a CRM.
