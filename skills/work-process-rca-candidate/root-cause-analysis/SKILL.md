---
name: root-cause-analysis
version: 1.0.1
capability_id: WX-WORK-S011
metadata:
  work:
    stableId: S011
    evalSuiteId: S011
    domain: Operations
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S011-root-cause-analysis.md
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
        profile:
          type: string
          const: process-deviation
        processKey:
          type: string
          minLength: 1
          maxLength: 80
        baseline:
          type: object
          properties:
            evidenceId:
              type: string
              minLength: 1
              maxLength: 80
            outcome:
              type: string
              enum:
                - deviation
                - no-deviation
          required:
            - evidenceId
            - outcome
          additionalProperties: false
        checks:
          type: array
          items:
            type: object
            properties:
              removed:
                type: string
                enum:
                  - occurrence
                  - escape
              observation:
                type: object
                properties:
                  evidenceId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  outcome:
                    type: string
                    enum:
                      - deviation
                      - no-deviation
                required:
                  - evidenceId
                  - outcome
                additionalProperties: false
            required:
              - removed
              - observation
            additionalProperties: false
          maxItems: 2
      required:
        - syntheticOnly
        - profile
        - processKey
        - baseline
        - checks
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: matched-counterfactual-preview
        processKey:
          type: string
          minLength: 1
          maxLength: 80
        status:
          type: string
          enum:
            - inconclusive
            - provisional
        baselineEvidenceId:
          type: string
          minLength: 1
          maxLength: 80
        supportedChecks:
          type: array
          items:
            type: object
            properties:
              removed:
                type: string
                enum:
                  - occurrence
                  - escape
              evidenceId:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - removed
              - evidenceId
            additionalProperties: false
        openQuestions:
          type: array
          items:
            type: string
          minItems: 1
      required:
        - scope
        - processKey
        - status
        - baselineEvidenceId
        - supportedChecks
        - openQuestions
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S011 synthetic process-deviation counterfactual preview

Validate synthetic input and call analyze(input) in scripts/analyze.cjs.

Use distinct baseline and intervention evidence IDs. Compare occurrence and escape checks independently.

Return provisional or inconclusive. Evidence IDs in this preview are synthetic observations, pending independent source and condition verification.
