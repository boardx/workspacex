---
name: investment-thesis
version: 0.1.0
capability_id: WX-WORK-S094
metadata:
  work:
    stableId: S094
    evalSuiteId: S094
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S094-investment-thesis.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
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
        compatibility:
          type: string
          const: S094-synthetic-thesis-evidence-v1
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: review-hypothesis-evidence
        overlay:
          type: string
          enum:
            - en-US
            - zh-CN
        asOf:
          type: string
          format: date
        evidenceValidFrom:
          type: string
          format: date
        hypotheses:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              statement:
                type: string
                minLength: 1
                maxLength: 300
            required:
              - id
              - statement
            additionalProperties: false
          minItems: 1
          maxItems: 20
        evidence:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              hypothesisId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              sourceRef:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              date:
                type: string
                format: date
              relation:
                type: string
                enum:
                  - supports
                  - contradicts
                  - inconclusive
            required:
              - id
              - hypothesisId
              - sourceRef
              - date
              - relation
            additionalProperties: false
          maxItems: 80
      required:
        - compatibility
        - syntheticOnly
        - mode
        - overlay
        - asOf
        - evidenceValidFrom
        - hypotheses
        - evidence
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            status:
              type: string
              const: draft-review-required
            asOf:
              type: string
              format: date
            evidenceValidFrom:
              type: string
              format: date
            hypotheses:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  statement:
                    type: string
                    minLength: 1
                    maxLength: 300
                  state:
                    type: string
                    enum:
                      - supporting-evidence-only
                      - contradictory-evidence-only
                      - conflicting
                      - insufficient-evidence
                  supporting:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,100}$
                    maxItems: 80
                  contradicting:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,100}$
                    maxItems: 80
                  inconclusive:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,100}$
                    maxItems: 80
                  stale:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Za-z0-9_-]{1,100}$
                    maxItems: 80
                required:
                  - id
                  - statement
                  - state
                  - supporting
                  - contradicting
                  - inconclusive
                  - stale
                additionalProperties: false
              minItems: 1
              maxItems: 20
            evidence:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  hypothesisId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  sourceRef:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  date:
                    type: string
                    format: date
                  relation:
                    type: string
                    enum:
                      - supports
                      - contradicts
                      - inconclusive
                required:
                  - id
                  - hypothesisId
                  - sourceRef
                  - date
                  - relation
                additionalProperties: false
              maxItems: 80
          required:
            - ok
            - status
            - asOf
            - evidenceValidFrom
            - hypotheses
            - evidence
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              const: S094_INPUT_INVALID
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S094 synthetic thesis evidence worksheet

Call review(input) in scripts/review.cjs with bounded synthetic hypotheses and dated, preclassified evidence.

Keep supporting, contrary, inconclusive and stale evidence visible. Evidence classifications remain supplied worksheet labels for human review.

Do not issue investment recommendations, rankings, forecasts, or trade decisions.
