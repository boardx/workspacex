---
name: process-mapping
version: 2.0.0
capability_id: WX-WORK-S018
metadata:
  work:
    stableId: S018
    evalSuiteId: S018
    domain: Operations
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S018-process-mapping.md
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
        processKey:
          type: string
          minLength: 1
          maxLength: 80
        handoff:
          type: object
          properties:
            fromLane:
              type: string
              minLength: 1
              maxLength: 80
            toLane:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - fromLane
            - toLane
          additionalProperties: false
        observations:
          type: array
          items:
            type: object
            properties:
              evidenceId:
                type: string
                minLength: 1
                maxLength: 80
              queuedAtMs:
                type: integer
                minimum: 0
                maximum: 9007199254740991
              startedAtMs:
                type: integer
                minimum: 0
                maximum: 9007199254740991
            required:
              - evidenceId
              - queuedAtMs
              - startedAtMs
            additionalProperties: false
          maxItems: 300
      required:
        - syntheticOnly
        - processKey
        - handoff
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: handoff-wait-preview
        processKey:
          type: string
          minLength: 1
          maxLength: 80
        wait:
          type: object
          properties:
            kind:
              type: string
              const: wait
            lane:
              type: string
              minLength: 1
              maxLength: 80
            timing:
              anyOf:
                - type: object
                  properties:
                    basis:
                      type: string
                      const: unknown
                  required:
                    - basis
                  additionalProperties: false
                - type: object
                  properties:
                    basis:
                      type: string
                      const: measured
                    p50Ms:
                      type: integer
                    p90Ms:
                      type: integer
                    evidenceIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 80
                      minItems: 1
                    sampleCount:
                      type: integer
                      minimum: 1
                  required:
                    - basis
                    - p50Ms
                    - p90Ms
                    - evidenceIds
                    - sampleCount
                  additionalProperties: false
          required:
            - kind
            - lane
            - timing
          additionalProperties: false
        openQuestions:
          type: array
          items:
            type: string
      required:
        - scope
        - processKey
        - wait
        - openQuestions
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S018 synthetic handoff wait preview

Validate the synthetic input and call measure(input) in scripts/measure.cjs.

Report the measured queue duration separately from activity, using nearest-rank p50 and p90.

Never substitute an estimate for missing timestamps. This preview covers one cross-lane handoff.
