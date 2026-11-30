---
name: process-mapping
version: 3.0.0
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
        source:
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
        - syntheticOnly
        - processKey
        - handoff
        - observations
        - source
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
        status:
          type: string
          const: draft-unconfirmed
        source:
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
        nodes:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 80
              kind:
                type: string
                enum:
                  - handoff
                  - wait
                  - activity
              lane:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - id
              - kind
              - lane
            additionalProperties: false
          minItems: 3
          maxItems: 3
        edges:
          type: array
          items:
            type: object
            properties:
              from:
                type: string
                minLength: 1
                maxLength: 80
              to:
                type: string
                minLength: 1
                maxLength: 80
              kind:
                type: string
                enum:
                  - handoff
                  - sequence
            required:
              - from
              - to
              - kind
            additionalProperties: false
          minItems: 2
          maxItems: 2
      required:
        - scope
        - processKey
        - wait
        - openQuestions
        - status
        - source
        - nodes
        - edges
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S018 synthetic handoff wait preview

The trial worker verifies the project log version and digest and calls measure(input) in scripts/measure.cjs with the authorized synthetic bytes.

Report the measured queue duration separately from activity, using nearest-rank p50 and p90.

Never substitute an estimate for missing timestamps. This unconfirmed preview covers one cross-lane handoff.
