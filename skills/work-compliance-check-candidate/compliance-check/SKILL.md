---
name: compliance-check
version: 0.1.0
capability_id: WX-WORK-S112
metadata:
  work:
    stableId: S112
    evalSuiteId: S112
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S112-compliance-check.md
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
        intent:
          type: string
          const: check-supplied-evidence-rules
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        checklist:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            rules:
              type: array
              items:
                anyOf:
                  - type: object
                    properties:
                      ruleId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      metricId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      kind:
                        type: string
                        const: flag
                      expected:
                        type: boolean
                    required:
                      - ruleId
                      - metricId
                      - kind
                      - expected
                    additionalProperties: false
                  - type: object
                    properties:
                      ruleId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      metricId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      kind:
                        type: string
                        const: limit
                      operator:
                        type: string
                        enum:
                          - at-most
                          - at-least
                      unit:
                        type: string
                        enum:
                          - count
                          - calendar-days
                          - basis-points
                      threshold:
                        type: integer
                        minimum: -1000000000
                        maximum: 1000000000
                    required:
                      - ruleId
                      - metricId
                      - kind
                      - operator
                      - unit
                      - threshold
                    additionalProperties: false
              minItems: 1
              maxItems: 30
          required:
            - source
            - jurisdiction
            - rules
          additionalProperties: false
        evidence:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            observations:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  value:
                    anyOf:
                      - type: object
                        properties:
                          kind:
                            type: string
                            const: flag
                          value:
                            type: boolean
                        required:
                          - kind
                          - value
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            type: string
                            const: number
                          value:
                            type: integer
                            minimum: -1000000000
                            maximum: 1000000000
                          unit:
                            type: string
                            enum:
                              - count
                              - calendar-days
                              - basis-points
                        required:
                          - kind
                          - value
                          - unit
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            type: string
                            const: unknown
                        required:
                          - kind
                        additionalProperties: false
                  source:
                    type: object
                    properties:
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - versionId
                      - sha256
                    additionalProperties: false
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - metricId
                  - value
                  - source
                  - anchor
                additionalProperties: false
              maxItems: 50
          required:
            - source
            - observations
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - checklist
        - evidence
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        sourceRefs:
          type: object
          properties:
            checklist:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            evidence:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - checklist
            - evidence
          additionalProperties: false
        matrix:
          type: array
          items:
            type: object
            properties:
              ruleId:
                type: string
                minLength: 1
                maxLength: 80
              metricId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - matches-checklist
                  - deviation
                  - missing
                  - unknown
                  - conflicting
                  - incomparable
                  - blocked-overlay
              findings:
                type: array
                items:
                  type: object
                  properties:
                    metricId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    value:
                      anyOf:
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: flag
                            value:
                              type: boolean
                          required:
                            - kind
                            - value
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: number
                            value:
                              type: integer
                              minimum: -1000000000
                              maximum: 1000000000
                            unit:
                              type: string
                              enum:
                                - count
                                - calendar-days
                                - basis-points
                          required:
                            - kind
                            - value
                            - unit
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: unknown
                          required:
                            - kind
                          additionalProperties: false
                    source:
                      type: object
                      properties:
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 80
                        sha256:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                      required:
                        - versionId
                        - sha256
                      additionalProperties: false
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                  required:
                    - metricId
                    - value
                    - source
                    - anchor
                  additionalProperties: false
                maxItems: 50
            required:
              - ruleId
              - metricId
              - status
              - findings
            additionalProperties: false
          minItems: 1
          maxItems: 30
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-supplied-checklist-only
        unknownRuleIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 30
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - collect-comparable-evidence
              - review-checklist-deviations
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allRulesObserved:
              type: boolean
          required:
            - overlayMatches
            - allRulesObserved
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - unresolved-rules
              - observed-deviation
          maxItems: 3
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - sourceRefs
        - matrix
        - assumptions
        - unknownRuleIds
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S112 synthetic checklist check

Call check(input) in scripts/check.cjs with a fixed synthetic checklist and typed observations.

Compare explicit Boolean evidence or a compatible numeric unit to the supplied rule. Keep gaps, conflict and incompatibility visible.

Keep evaluation pending human review. Do not certify compliance or execute an action.
