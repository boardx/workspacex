---
name: scenario-analysis
version: 1.0.1
capability_id: WX-WORK-S013
metadata:
  work:
    stableId: S013
    evalSuiteId: S013
    domain: Shared
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S013-scenario-analysis.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        compatibility:
          type: string
          const: S013-synthetic-two-axis-v1
        focalQuestion:
          type: string
          minLength: 1
          maxLength: 160
        decisionObject:
          type: string
          minLength: 1
          maxLength: 160
        horizonUntil:
          type: string
          pattern: ^20\d{2}-\d{2}-\d{2}$
        baseline:
          type: object
          properties:
            metricId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            value:
              type: integer
              minimum: -1000000000
              maximum: 1000000000
            asOf:
              type: string
              pattern: ^20\d{2}-\d{2}-\d{2}$
            unit:
              type: string
              minLength: 1
              maxLength: 160
            direction:
              type: string
              enum:
                - higher-better
                - lower-better
          required:
            - metricId
            - value
            - asOf
            - unit
            - direction
          additionalProperties: false
        axes:
          type: array
          items:
            type: object
            properties:
              driverId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,120}$
              impact:
                type: integer
                minimum: 1
                maximum: 5
              uncertainty:
                type: integer
                minimum: 1
                maximum: 5
              values:
                type: array
                items:
                  type: object
                  properties:
                    valueId:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,120}$
                    delta:
                      type: integer
                      minimum: -1000000000
                      maximum: 1000000000
                    signpost:
                      type: object
                      properties:
                        signal:
                          type: string
                          minLength: 1
                          maxLength: 160
                        threshold:
                          type: string
                          minLength: 1
                          maxLength: 160
                        observeVia:
                          type: string
                          minLength: 1
                          maxLength: 160
                      required:
                        - signal
                        - threshold
                        - observeVia
                      additionalProperties: false
                  required:
                    - valueId
                    - delta
                    - signpost
                  additionalProperties: false
                minItems: 2
                maxItems: 2
            required:
              - driverId
              - impact
              - uncertainty
              - values
            additionalProperties: false
          minItems: 2
          maxItems: 2
        independentAxes:
          type: boolean
        syntheticOnly:
          type: boolean
          const: true
        source:
          type: object
          properties:
            artifactId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,120}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - artifactId
            - versionId
            - sha256
          additionalProperties: false
      required:
        - compatibility
        - focalQuestion
        - decisionObject
        - horizonUntil
        - baseline
        - axes
        - independentAxes
        - syntheticOnly
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            scope:
              type: string
              const: two-axis-provisional
            method:
              type: string
              const: axes-2x2
            focalQuestion:
              type: string
              minLength: 1
              maxLength: 160
            decisionObject:
              type: string
              minLength: 1
              maxLength: 160
            horizonUntil:
              type: string
              pattern: ^20\d{2}-\d{2}-\d{2}$
            source:
              type: object
              properties:
                artifactId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,120}$
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
            scenarios:
              type: array
              items:
                type: object
                properties:
                  assignment:
                    type: array
                    items:
                      type: object
                      properties:
                        driverId:
                          type: string
                          pattern: ^[A-Za-z0-9_-]{1,120}$
                        valueId:
                          type: string
                          pattern: ^[A-Za-z0-9_-]{1,120}$
                      required:
                        - driverId
                        - valueId
                      additionalProperties: false
                    minItems: 2
                    maxItems: 2
                  metric:
                    type: object
                    properties:
                      metricId:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,120}$
                      unit:
                        type: string
                        minLength: 1
                        maxLength: 160
                      baseline:
                        type: integer
                        minimum: -1000000000
                        maximum: 1000000000
                      deltas:
                        type: array
                        items:
                          type: integer
                          minimum: -1000000000
                          maximum: 1000000000
                        minItems: 2
                        maxItems: 2
                      result:
                        type: integer
                    required:
                      - metricId
                      - unit
                      - baseline
                      - deltas
                      - result
                    additionalProperties: false
                  signposts:
                    type: array
                    items:
                      type: object
                      properties:
                        signal:
                          type: string
                          minLength: 1
                          maxLength: 160
                        threshold:
                          type: string
                          minLength: 1
                          maxLength: 160
                        observeVia:
                          type: string
                          minLength: 1
                          maxLength: 160
                      required:
                        - signal
                        - threshold
                        - observeVia
                      additionalProperties: false
                    minItems: 2
                    maxItems: 2
                  isDownside:
                    type: boolean
                  probability:
                    type: "null"
                required:
                  - assignment
                  - metric
                  - signposts
                  - isDownside
                  - probability
                additionalProperties: false
              minItems: 4
              maxItems: 4
            warnings:
              type: array
              items:
                type: string
                enum:
                  - W_NO_DOWNSIDE
                  - W_PROBABILITY_OMITTED
              minItems: 1
              maxItems: 2
          required:
            - ok
            - scope
            - method
            - focalQuestion
            - decisionObject
            - horizonUntil
            - source
            - scenarios
            - warnings
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: object
              properties:
                code:
                  type: string
                  enum:
                    - E_INVALID_INPUT
                    - E_AXES_NOT_INDEPENDENT
                    - E_INSUFFICIENT_UNCERTAINTY
              required:
                - code
              additionalProperties: false
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S013 bounded two-axis scenario candidate

Call scenarios(input) in scripts/scenarios.cjs for one synthetic baseline and two explicit hypothetical axes.

Compute four additive sensitivity cases using the supplied deltas and preserve exact signposts and source coordinates.

No probabilities, recommendation, forecast, or independent verification of the source assumptions.
