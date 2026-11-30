---
name: ai-transformation-assessment
version: 0.1.0
capability_id: WX-WORK-S200
metadata:
  work:
    stableId: S200
    evalSuiteId: S200
    domain: Executive & Strategy
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S200-ai-transformation-assessment.md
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
        scope:
          type: string
          const: offline-transformation-evidence
        workstreamIds:
          type: array
          items:
            type: string
            pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
          minItems: 1
          maxItems: 20
        observations:
          type: array
          items:
            type: object
            properties:
              workstreamId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              facet:
                type: string
                enum:
                  - baseline
                  - accountability
                  - evaluation
                  - rollback
              evidenceRef:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              outcome:
                type: string
                enum:
                  - present
                  - gap
            required:
              - workstreamId
              - facet
              - evidenceRef
              - outcome
            additionalProperties: false
          maxItems: 160
      required:
        - syntheticOnly
        - scope
        - workstreamIds
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        workstreams:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              readiness:
                type: string
                enum:
                  - needs-evidence
                  - has-gaps
                  - ready-for-review
              checks:
                type: array
                items:
                  type: object
                  properties:
                    facet:
                      type: string
                      enum:
                        - baseline
                        - accountability
                        - evaluation
                        - rollback
                    state:
                      type: string
                      enum:
                        - missing
                        - present
                        - gap
                        - conflicting
                    evidenceRefs:
                      type: array
                      items:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      maxItems: 160
                  required:
                    - facet
                    - state
                    - evidenceRefs
                  additionalProperties: false
                minItems: 4
                maxItems: 4
            required:
              - id
              - readiness
              - checks
            additionalProperties: false
          minItems: 1
          maxItems: 20
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - workstreams
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S200 offline transformation evidence review

Call assess(input) in scripts/assess.cjs to check bounded synthetic workstream observations.

Retain evidence references and distinguish absent, conflicting and unfavorable evidence for human review.
