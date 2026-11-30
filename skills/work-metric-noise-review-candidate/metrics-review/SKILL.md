---
name: metrics-review
version: 1.0.1
capability_id: WX-WORK-S072
metadata:
  work:
    stableId: S072
    evalSuiteId: S072
    domain: Product
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S072-metrics-review.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
      - zh-CN
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        metricId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        definitionVersion:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 120
              pattern: \S
            - type: "null"
        current:
          type: object
          properties:
            periodId:
              type: string
              minLength: 1
              maxLength: 120
              pattern: \S
            shapeKey:
              type: string
              minLength: 1
              maxLength: 120
              pattern: \S
            definitionVersion:
              type: string
              minLength: 1
              maxLength: 120
              pattern: \S
            numerator:
              type: integer
              minimum: 0
              maximum: 1000000000
            denominator:
              type: integer
              minimum: 0
              maximum: 1000000000
          required:
            - periodId
            - shapeKey
            - definitionVersion
            - numerator
            - denominator
          additionalProperties: false
        alignedHistory:
          type: array
          items:
            type: object
            properties:
              periodId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              shapeKey:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              definitionVersion:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              numerator:
                type: integer
                minimum: 0
                maximum: 1000000000
              denominator:
                type: integer
                minimum: 0
                maximum: 1000000000
            required:
              - periodId
              - shapeKey
              - definitionVersion
              - numerator
              - denominator
            additionalProperties: false
          maxItems: 52
        k:
          type: number
          minimum: 2
          maximum: 5
        minDenominator:
          type: integer
          minimum: 1
          maximum: 1000000
      required:
        - syntheticOnly
        - metricId
        - definitionVersion
        - current
        - alignedHistory
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-rate-noise-review
        metricId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        currentRate:
          anyOf:
            - type: number
              minimum: 0
              maximum: 1
            - type: "null"
        historyUsed:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          maxItems: 52
        verdict:
          type: string
          enum:
            - caller-declared
            - untrusted
            - incomparable
        reason:
          type: string
          enum:
            - no-definition
            - definition-changed
            - insufficient-sample
            - no-baseline
            - within-band
            - outside-band
        movement:
          type: string
          enum:
            - up
            - down
            - flat
            - not-evaluated
            - insufficient-sample
            - no-baseline
        confidence:
          type: string
          const: low
        noiseBand:
          anyOf:
            - type: object
              properties:
                center:
                  type: number
                  minimum: 0
                  maximum: 1
                mad:
                  type: number
                  minimum: 0
                  maximum: 1
                lower:
                  type: number
                upper:
                  type: number
              required:
                - center
                - mad
                - lower
                - upper
              additionalProperties: false
            - type: "null"
        cause:
          type: string
          const: not-assessed
      required:
        - mode
        - metricId
        - currentRate
        - historyUsed
        - verdict
        - reason
        - movement
        - confidence
        - noiseBand
        - cause
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S072 synthetic rate noise review

Validate the structured synthetic fixture and call review(input) in scripts/review.cjs.

Require a matching declared definition, aligned period shapes, and adequate denominator before comparing a rate with a median and MAD noise band.

This is an aggregate synthetic preview. It does not validate a production metric definition, infer causal impact, or certify experiment readiness.
