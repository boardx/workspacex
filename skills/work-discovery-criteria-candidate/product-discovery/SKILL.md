---
name: product-discovery
version: 1.0.1
capability_id: WX-WORK-S061
metadata:
  work:
    stableId: S061
    evalSuiteId: S061
    domain: Product & Design
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S061-product-discovery.md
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
        tests:
          type: array
          items:
            type: object
            properties:
              assumptionId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              category:
                type: string
                enum:
                  - desirability-problem
                  - desirability-solution
              method:
                type: string
                const: interview-past-behavior
              targetRung:
                type: string
                enum:
                  - said
                  - did-past
                  - did-now
                  - paid-or-committed
              pass:
                type: object
                properties:
                  metric:
                    type: string
                    enum:
                      - participants
                      - experienceParticipants
                      - independentRootCount
                  numerator:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  denominator:
                    type: integer
                    minimum: 5
                    maximum: 10000
                  op:
                    type: string
                    const: ">="
                  label:
                    type: string
                    minLength: 1
                    maxLength: 200
                required:
                  - metric
                  - numerator
                  - denominator
                  - op
                additionalProperties: false
              fail:
                type: object
                properties:
                  metric:
                    type: string
                    enum:
                      - participants
                      - experienceParticipants
                      - independentRootCount
                  numerator:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  denominator:
                    type: integer
                    minimum: 5
                    maximum: 10000
                  op:
                    type: string
                    const: <=
                  label:
                    type: string
                    minLength: 1
                    maxLength: 200
                required:
                  - metric
                  - numerator
                  - denominator
                  - op
                additionalProperties: false
              minSample:
                type: object
                properties:
                  unit:
                    type: string
                    const: participants
                  n:
                    type: integer
                    minimum: 5
                    maximum: 10000
                required:
                  - unit
                  - n
                additionalProperties: false
            required:
              - assumptionId
              - category
              - method
              - targetRung
              - pass
              - fail
              - minSample
            additionalProperties: false
          minItems: 1
          maxItems: 5
      required:
        - syntheticOnly
        - tests
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: criteria-validation-only
        criteriaDigest:
          type: string
          pattern: ^[0-9a-f]{64}$
        tests:
          type: array
          items:
            type: object
            properties:
              assumptionId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              targetRung:
                type: string
                enum:
                  - said
                  - did-past
                  - did-now
                  - paid-or-committed
              pass:
                type: object
                properties:
                  metric:
                    type: string
                    enum:
                      - participants
                      - experienceParticipants
                      - independentRootCount
                  numerator:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  denominator:
                    type: integer
                    minimum: 5
                    maximum: 10000
                  op:
                    type: string
                    const: ">="
                required:
                  - metric
                  - numerator
                  - denominator
                  - op
                additionalProperties: false
              fail:
                type: object
                properties:
                  metric:
                    type: string
                    enum:
                      - participants
                      - experienceParticipants
                      - independentRootCount
                  numerator:
                    type: integer
                    minimum: 0
                    maximum: 10000
                  denominator:
                    type: integer
                    minimum: 5
                    maximum: 10000
                  op:
                    type: string
                    const: <=
                required:
                  - metric
                  - numerator
                  - denominator
                  - op
                additionalProperties: false
              minSample:
                type: object
                properties:
                  unit:
                    type: string
                    const: participants
                  n:
                    type: integer
                    minimum: 5
                    maximum: 10000
                required:
                  - unit
                  - n
                additionalProperties: false
            required:
              - assumptionId
              - targetRung
              - pass
              - fail
              - minSample
            additionalProperties: false
          minItems: 1
          maxItems: 5
        researchStarted:
          type: boolean
          const: false
        evidenceStatus:
          type: string
          const: not-evaluated
      required:
        - mode
        - criteriaDigest
        - tests
        - researchStarted
        - evidenceStatus
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S061 synthetic discovery criterion validation

Validate the structured synthetic fixture and call freeze(input) in scripts/freeze.cjs.

Validate explicit interview pass/fail thresholds and freeze their canonical criteria without presentation labels.

This slice uses synthetic authored criteria and neither runs research, contacts participants, reads customer data nor interprets results.
