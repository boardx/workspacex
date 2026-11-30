---
name: budget-planning
version: 0.2.0
capability_id: WX-WORK-S080
metadata:
  work:
    stableId: S080
    evalSuiteId: S080
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S080-budget-planning.md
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
        month:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        currency:
          type: string
          enum:
            - CNY
            - USD
        planCap:
          type: object
          properties:
            minorUnits:
              anyOf:
                - type: string
                  pattern: ^(?:0|[1-9][0-9]{0,17})$
                - type: "null"
            evidenceId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - minorUnits
            - evidenceId
          additionalProperties: false
        centers:
          type: array
          items:
            type: object
            properties:
              centerId:
                type: string
                minLength: 1
                maxLength: 100
              cap:
                type: object
                properties:
                  minorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - minorUnits
                  - evidenceId
                additionalProperties: false
            required:
              - centerId
              - cap
            additionalProperties: false
          minItems: 1
          maxItems: 30
        allocations:
          type: array
          items:
            type: object
            properties:
              allocationId:
                type: string
                minLength: 1
                maxLength: 100
              centerId:
                type: string
                minLength: 1
                maxLength: 100
              minorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|[1-9][0-9]{0,17})$
                  - type: "null"
              evidenceId:
                type: string
                minLength: 1
                maxLength: 100
            required:
              - allocationId
              - centerId
              - minorUnits
              - evidenceId
            additionalProperties: false
          minItems: 1
          maxItems: 100
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            caps:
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
            allocations:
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
            - caps
            - allocations
          additionalProperties: false
      required:
        - syntheticOnly
        - month
        - currency
        - planCap
        - centers
        - allocations
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-budget-allocation-draft
        month:
          type: string
          pattern: ^\d{4}-(0[1-9]|1[0-2])$
        currency:
          type: string
          enum:
            - CNY
            - USD
        plan:
          type: object
          properties:
            state:
              type: string
              enum:
                - within-cap
                - over-cap
                - unverifiable
            cap:
              type: object
              properties:
                minorUnits:
                  anyOf:
                    - type: string
                      pattern: ^(?:0|[1-9][0-9]{0,17})$
                    - type: "null"
                evidenceId:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - minorUnits
                - evidenceId
              additionalProperties: false
            knownSubtotalMinorUnits:
              type: string
              pattern: ^(?:0|[1-9][0-9]{0,21})$
            finalTotalMinorUnits:
              anyOf:
                - type: string
                  pattern: ^(?:0|[1-9][0-9]{0,21})$
                - type: "null"
            knownOverageMinorUnits:
              anyOf:
                - type: string
                  pattern: ^(?:0|[1-9][0-9]{0,21})$
                - type: "null"
            missingAllocationIds:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 100
              maxItems: 100
          required:
            - state
            - cap
            - knownSubtotalMinorUnits
            - finalTotalMinorUnits
            - knownOverageMinorUnits
            - missingAllocationIds
          additionalProperties: false
        centers:
          type: array
          items:
            type: object
            properties:
              state:
                type: string
                enum:
                  - within-cap
                  - over-cap
                  - unverifiable
              cap:
                type: object
                properties:
                  minorUnits:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]{0,17})$
                      - type: "null"
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - minorUnits
                  - evidenceId
                additionalProperties: false
              knownSubtotalMinorUnits:
                type: string
                pattern: ^(?:0|[1-9][0-9]{0,21})$
              finalTotalMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|[1-9][0-9]{0,21})$
                  - type: "null"
              knownOverageMinorUnits:
                anyOf:
                  - type: string
                    pattern: ^(?:0|[1-9][0-9]{0,21})$
                  - type: "null"
              missingAllocationIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 100
              centerId:
                type: string
                minLength: 1
                maxLength: 100
              allocations:
                type: array
                items:
                  type: object
                  properties:
                    allocationId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    centerId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    minorUnits:
                      anyOf:
                        - type: string
                          pattern: ^(?:0|[1-9][0-9]{0,17})$
                        - type: "null"
                    evidenceId:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - allocationId
                    - centerId
                    - minorUnits
                    - evidenceId
                  additionalProperties: false
                maxItems: 100
            required:
              - state
              - cap
              - knownSubtotalMinorUnits
              - finalTotalMinorUnits
              - knownOverageMinorUnits
              - missingAllocationIds
              - centerId
              - allocations
            additionalProperties: false
          minItems: 1
          maxItems: 30
        validation:
          type: string
          enum:
            - ready-for-review
            - needs-resolution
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
            caps:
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
            allocations:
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
            - caps
            - allocations
          additionalProperties: false
      required:
        - scope
        - month
        - currency
        - plan
        - centers
        - validation
        - requiresHumanReview
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S080 budget allocation draft

The trial worker passes current authorized cap and allocation artifacts to scripts/plan.cjs.

Retain cap and allocation evidence, compute known subtotals, and show where missing inputs prevent cap validation.
