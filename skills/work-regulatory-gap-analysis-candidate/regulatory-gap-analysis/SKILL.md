---
name: regulatory-gap-analysis
version: 0.1.0
capability_id: WX-WORK-S109
metadata:
  work:
    stableId: S109
    evalSuiteId: S109
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S109-regulatory-gap-analysis.md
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
          const: compare-controls-to-supplied-requirements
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
            asOf:
              type: string
              format: date
          required:
            - projectId
            - jurisdiction
            - asOf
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
            requirements:
              type: array
              items:
                type: object
                properties:
                  requirementId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  controlId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  effectiveFrom:
                    type: string
                    format: date
                required:
                  - requirementId
                  - controlId
                  - effectiveFrom
                additionalProperties: false
              minItems: 1
              maxItems: 40
          required:
            - source
            - jurisdiction
            - requirements
          additionalProperties: false
        controlRegister:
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
                  controlId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  observedOn:
                    type: string
                    format: date
                  state:
                    type: string
                    enum:
                      - implemented
                      - not-implemented
                      - unknown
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
                  - controlId
                  - observedOn
                  - state
                  - source
                  - anchor
                additionalProperties: false
              maxItems: 60
          required:
            - source
            - observations
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - checklist
        - controlRegister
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
            asOf:
              type: string
              format: date
          required:
            - projectId
            - jurisdiction
            - asOf
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        evidence:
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
            controlRegister:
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
            - controlRegister
          additionalProperties: false
        matrix:
          type: array
          items:
            type: object
            properties:
              requirementId:
                type: string
                minLength: 1
                maxLength: 80
              controlId:
                type: string
                minLength: 1
                maxLength: 80
              effectiveFrom:
                type: string
                format: date
              status:
                type: string
                enum:
                  - documented-control
                  - identified-gap
                  - missing-evidence
                  - conflicting-evidence
                  - scheduled-requirement
                  - blocked-overlay
              observedOn:
                anyOf:
                  - type: string
                    format: date
                  - type: "null"
              findings:
                type: array
                items:
                  type: object
                  properties:
                    controlId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    observedOn:
                      type: string
                      format: date
                    state:
                      type: string
                      enum:
                        - implemented
                        - not-implemented
                        - unknown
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
                    - controlId
                    - observedOn
                    - state
                    - source
                    - anchor
                  additionalProperties: false
                maxItems: 60
            required:
              - requirementId
              - controlId
              - effectiveFrom
              - status
              - observedOn
              - findings
            additionalProperties: false
          minItems: 1
          maxItems: 40
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: scope-and-requirements-supplied-by-checklist
        unknownRequirementIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 40
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - collect-current-evidence
              - review-identified-control-gaps
              - review-upcoming-requirements
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            currentRequirementsDocumented:
              type: boolean
          required:
            - overlayMatches
            - currentRequirementsDocumented
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - matrix
        - assumptions
        - unknownRequirementIds
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S109 synthetic control gap evidence matrix

Call compare(input) in scripts/compare.cjs with a synthetic jurisdiction checklist and explicit dated control observations.

Compare the latest eligible observations against the supplied requirement map. Preserve missing, conflicting and upcoming rows and exact evidence references.

Keep output pending human review. Do not infer applicability, certify compliance, or create actions.
