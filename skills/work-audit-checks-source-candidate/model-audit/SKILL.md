---
name: model-audit
version: 0.2.0
capability_id: WX-WORK-S090
metadata:
  work:
    stableId: S090
    evalSuiteId: S090
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S090-model-audit.md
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
        inputs:
          type: array
          items:
            type: object
            properties:
              cellId:
                type: string
                minLength: 1
                maxLength: 80
              value:
                anyOf:
                  - type: integer
                    minimum: -1000000000000
                    maximum: 1000000000000
                  - type: "null"
              evidenceRef:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - cellId
              - value
              - evidenceRef
            additionalProperties: false
          maxItems: 100
        checks:
          type: array
          items:
            type: object
            properties:
              cellId:
                type: string
                minLength: 1
                maxLength: 80
              terms:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 80
                minItems: 1
                maxItems: 20
              reported:
                anyOf:
                  - type: integer
                    minimum: -1000000000000
                    maximum: 1000000000000
                  - type: "null"
              evidenceRef:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - cellId
              - terms
              - reported
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 50
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            model:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - model
          additionalProperties: false
      required:
        - syntheticOnly
        - inputs
        - checks
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: linear-sum-audit
        checks:
          type: array
          items:
            type: object
            properties:
              cellId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - match
                  - formula-mismatch
                  - unknown
              expected:
                anyOf:
                  - type: integer
                  - type: "null"
              reported:
                anyOf:
                  - type: integer
                    minimum: -1000000000000
                    maximum: 1000000000000
                  - type: "null"
              formulaEvidence:
                type: string
                minLength: 1
                maxLength: 80
              inputEvidence:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 80
              unknownTerms:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 80
            required:
              - cellId
              - status
              - expected
              - reported
              - formulaEvidence
              - inputEvidence
              - unknownTerms
            additionalProperties: false
        requiresReview:
          type: boolean
          const: true
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            model:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 80
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - model
          additionalProperties: false
      required:
        - scope
        - checks
        - requiresReview
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S090 model-audit synthetic candidate

Use only the worker-bound exact project files and call check(input) in scripts/check.cjs.

Recompute one-level sums of referenced input cells, retaining unknown terms and source references. Refuse nested formulas.

Retain human review. Do not approve, publish, or write to sources.
