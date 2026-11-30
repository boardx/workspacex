---
name: experiment-design
version: 1.0.1
capability_id: WX-WORK-S071
metadata:
  work:
    stableId: S071
    evalSuiteId: S071
    domain: Product
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S071-experiment-design.md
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
        baseline:
          type: number
          exclusiveMinimum: 0
          exclusiveMaximum: 1
        practicalMde:
          type: number
          minimum: 0.000001
          maximum: 0.9
        direction:
          type: string
          enum:
            - increase
            - decrease
        alpha:
          type: number
          const: 0.05
        power:
          type: number
          const: 0.8
        analysisPopulation:
          type: string
          enum:
            - triggered
            - all-assigned
        triggerRate:
          type: number
          minimum: 0.01
          maximum: 1
        eligibleUnitsPerDay:
          type: integer
          minimum: 1
          maximum: 100000000
        trafficFraction:
          type: number
          minimum: 0.0001
          maximum: 1
        minDurationDays:
          type: integer
          minimum: 1
          maximum: 365
        maxDurationDays:
          type: integer
          minimum: 7
          maximum: 365
      required:
        - syntheticOnly
        - baseline
        - practicalMde
        - direction
        - alpha
        - power
        - analysisPopulation
        - triggerRate
        - eligibleUnitsPerDay
        - trafficFraction
        - minDurationDays
        - maxDurationDays
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-two-proportion-sizing
        status:
          type: string
          enum:
            - sizing-preview
            - infeasible-within-duration
        alpha:
          type: number
          const: 0.05
        power:
          type: number
          const: 0.8
        dilutionFactor:
          type: number
          minimum: 0.01
          maximum: 1
        effectiveMde:
          type: number
          minimum: 0.000001
          maximum: 0.9
        samplePerArm:
          type: integer
          exclusiveMinimum: 0
          minimum: -9007199254740991
          maximum: 9007199254740991
        requiredDurationDays:
          type: integer
          exclusiveMinimum: 0
          minimum: -9007199254740991
          maximum: 9007199254740991
        experimentStarted:
          type: boolean
          const: false
      required:
        - mode
        - status
        - alpha
        - power
        - dilutionFactor
        - effectiveMde
        - samplePerArm
        - requiredDurationDays
        - experimentStarted
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S071 synthetic two-proportion experiment sizing

Validate the structured synthetic fixture and call size(input) in scripts/size.cjs.

Calculate equal-arm sample size and whole-week duration at two-sided alpha 0.05 and power 0.8. Surface dilution and infeasibility without changing those parameters.

This is a synthetic sizing preview. It does not preregister hypotheses, choose experiment parameters, or assign subjects.
