---
name: business-review
version: 1.0.1
capability_id: WX-WORK-S155
metadata:
  work:
    stableId: S155
    evalSuiteId: S155
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S155-business-review.md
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
        period:
          type: object
          properties:
            start:
              type: string
              pattern: ^\d{4}-\d{2}-\d{2}$
            end:
              type: string
              pattern: ^\d{4}-\d{2}-\d{2}$
          required:
            - start
            - end
          additionalProperties: false
        commitments:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              metricRef:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              definitionVersion:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              polarity:
                type: string
                enum:
                  - higher-is-better
                  - lower-is-better
              targetValue:
                type: integer
                minimum: -1000000000
                maximum: 1000000000
              targetSetAt:
                type: string
                pattern: ^\d{4}-\d{2}-\d{2}$
              targetEvidenceRefId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              targetRevisions:
                type: array
                items:
                  type: object
                  properties:
                    value:
                      type: integer
                      minimum: -1000000000
                      maximum: 1000000000
                    revisedAt:
                      type: string
                      pattern: ^\d{4}-\d{2}-\d{2}$
                    evidenceRefId:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                  required:
                    - value
                    - revisedAt
                    - evidenceRefId
                  additionalProperties: false
                maxItems: 20
            required:
              - commitmentId
              - metricRef
              - definitionVersion
              - polarity
              - targetValue
              - targetSetAt
              - targetEvidenceRefId
              - targetRevisions
            additionalProperties: false
          minItems: 1
          maxItems: 100
        actuals:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              metricRef:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              definitionVersion:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              window:
                type: object
                properties:
                  start:
                    type: string
                    pattern: ^\d{4}-\d{2}-\d{2}$
                  end:
                    type: string
                    pattern: ^\d{4}-\d{2}-\d{2}$
                required:
                  - start
                  - end
                additionalProperties: false
              value:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
              evidenceRefId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
            required:
              - commitmentId
              - metricRef
              - definitionVersion
              - window
              - value
              - evidenceRefId
            additionalProperties: false
          maxItems: 100
        materiality:
          type: object
          properties:
            absThreshold:
              type: number
              minimum: 0
              maximum: 2000000000
            pctThreshold:
              type: number
              minimum: 0
              maximum: 200000000000
          required:
            - absThreshold
            - pctThreshold
          additionalProperties: false
      required:
        - syntheticOnly
        - period
        - commitments
        - actuals
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-target-scorecard
        period:
          type: object
          properties:
            start:
              type: string
              pattern: ^\d{4}-\d{2}-\d{2}$
            end:
              type: string
              pattern: ^\d{4}-\d{2}-\d{2}$
          required:
            - start
            - end
          additionalProperties: false
        scorecard:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              comparable:
                type: boolean
              incomparableReason:
                type: string
                enum:
                  - definition-mismatch
                  - window-mismatch
                  - no-actual
              basis:
                type: string
                const: target
              baseValue:
                type: integer
                minimum: -1000000000
                maximum: 1000000000
              actual:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
              absDelta:
                type:
                  - number
                  - "null"
              pctDelta:
                type:
                  - number
                  - "null"
              direction:
                type: string
                enum:
                  - favorable
                  - unfavorable
                  - within-band
                  - n/a
              significance:
                type: string
                enum:
                  - significant
                  - not-significant
                  - threshold-not-configured
                  - n/a
              targetRevisions:
                type: array
                items:
                  type: object
                  properties:
                    value:
                      type: integer
                      minimum: -1000000000
                      maximum: 1000000000
                    revisedAt:
                      type: string
                      pattern: ^\d{4}-\d{2}-\d{2}$
                    evidenceRefId:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                  required:
                    - value
                    - revisedAt
                    - evidenceRefId
                  additionalProperties: false
                maxItems: 20
              evidenceRefIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                minItems: 1
                maxItems: 22
            required:
              - commitmentId
              - comparable
              - basis
              - baseValue
              - actual
              - absDelta
              - pctDelta
              - direction
              - significance
              - targetRevisions
              - evidenceRefIds
            additionalProperties: false
          minItems: 1
          maxItems: 100
        coverageGaps:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              reason:
                type: string
                const: missing-actual
            required:
              - commitmentId
              - reason
            additionalProperties: false
          maxItems: 100
      required:
        - mode
        - period
        - scorecard
        - coverageGaps
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S155 synthetic target scorecard

Validate the structured synthetic fixture and call scorecard(input) in scripts/scorecard.cjs.

Align definition and observation window, compare the initial target, and report absent actuals or absent materiality settings explicitly.

Use integer synthetic metric observations and target-only comparisons. This does not fetch or authorize real records, explain causes, propose decisions, or distribute a review.
