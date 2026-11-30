---
name: scientific-research-planning
version: 1.0.1
capability_id: WX-WORK-S170
metadata:
  work:
    stableId: S170
    evalSuiteId: S170
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S170-scientific-research-planning.md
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
        compatibility:
          type: string
          const: S170-synthetic-organizational-frame-v1
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: plan
        planningRegime:
          type: string
          const: organizational
        decisionContext:
          anyOf:
            - type: object
              properties:
                decision:
                  type: string
                  minLength: 1
                  maxLength: 250
              required:
                - decision
              additionalProperties: false
            - type: "null"
        items:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
                pattern: ^Q(?:[1-9]|1[0-5])$
              frame:
                type: object
                properties:
                  subject:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 250
                      - type: "null"
                  change:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 250
                      - type: "null"
                  baseline:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 250
                      - type: "null"
                  metric:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 250
                      - type: "null"
                  timeWindow:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 250
                      - type: "null"
                required:
                  - subject
                  - change
                  - baseline
                  - metric
                  - timeWindow
                additionalProperties: false
            required:
              - questionId
              - frame
            additionalProperties: false
          minItems: 1
          maxItems: 15
      required:
        - compatibility
        - syntheticOnly
        - mode
        - planningRegime
        - decisionContext
        - items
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
            framework:
              type: string
              const: org-frame
            decisionContext:
              type: object
              properties:
                decision:
                  type: string
                  minLength: 1
                  maxLength: 250
              required:
                - decision
              additionalProperties: false
            items:
              type: array
              items:
                anyOf:
                  - type: object
                    properties:
                      questionId:
                        type: string
                        pattern: ^Q(?:[1-9]|1[0-5])$
                      frame:
                        type: object
                        properties:
                          subject:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          change:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          baseline:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          metric:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          timeWindow:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                        required:
                          - subject
                          - change
                          - baseline
                          - metric
                          - timeWindow
                        additionalProperties: false
                      status:
                        type: string
                        const: needs-context
                      openSlots:
                        type: array
                        items:
                          type: string
                          enum:
                            - subject
                            - change
                            - baseline
                            - metric
                            - timeWindow
                        minItems: 1
                        maxItems: 5
                    required:
                      - questionId
                      - frame
                      - status
                      - openSlots
                    additionalProperties: false
                  - type: object
                    properties:
                      questionId:
                        type: string
                        pattern: ^Q(?:[1-9]|1[0-5])$
                      frame:
                        type: object
                        properties:
                          subject:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          change:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          baseline:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          metric:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                          timeWindow:
                            anyOf:
                              - type: string
                                minLength: 1
                                maxLength: 250
                              - type: "null"
                        required:
                          - subject
                          - change
                          - baseline
                          - metric
                          - timeWindow
                        additionalProperties: false
                      status:
                        type: string
                        const: draft-ready
                      claimType:
                        type: string
                        const: descriptive
                      minimumEvidenceDesign:
                        type: string
                        const: system-record
                      answerCriteria:
                        type: string
                        const: matching-baseline-and-current-aggregate-records-with-identical-metric-definitions
                    required:
                      - questionId
                      - frame
                      - status
                      - claimType
                      - minimumEvidenceDesign
                      - answerCriteria
                    additionalProperties: false
              minItems: 1
              maxItems: 15
            limitations:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: string
                  const: descriptive-only
                - type: string
                  const: evidence-not-collected
          required:
            - ok
            - status
            - framework
            - decisionContext
            - items
            - limitations
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              enum:
                - PLAN_DECISION_CONTEXT_MISSING
                - PLAN_INPUT_INVALID
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S170 synthetic organizational desk-study framing

Call framePlan(input) in scripts/frame.cjs with a bounded fictional organizational decision and explicit comparison slots.

Open slots require clarification. Complete slots specify a descriptive comparison over matching internal system records.

This draft does not collect evidence, freeze an approved plan, or design clinical or experimental research.
