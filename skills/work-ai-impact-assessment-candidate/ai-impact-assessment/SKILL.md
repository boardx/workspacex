---
name: ai-impact-assessment
version: 0.1.0
capability_id: WX-WORK-S125
metadata:
  work:
    stableId: S125
    evalSuiteId: S125
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S125-ai-impact-assessment.md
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
          const: review-ai-impact-evidence
        scope:
          type: object
          properties:
            projectId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            systemId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - systemId
            - jurisdiction
          additionalProperties: false
        inventory:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            systemId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            traits:
              type: object
              properties:
                automatedDecision:
                  type:
                    - boolean
                    - "null"
                affectsPeople:
                  type:
                    - boolean
                    - "null"
                usesPersonalData:
                  type:
                    - boolean
                    - "null"
              required:
                - automatedDecision
                - affectsPeople
                - usesPersonalData
              additionalProperties: false
            observations:
              type: array
              items:
                type: object
                properties:
                  check:
                    type: string
                    enum:
                      - human-review
                      - appeal-path
                      - decision-monitoring
                      - data-review
                  finding:
                    type: string
                    enum:
                      - documented
                      - gap
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - check
                  - finding
                  - anchor
                additionalProperties: false
              maxItems: 20
          required:
            - source
            - systemId
            - traits
            - observations
          additionalProperties: false
        checklist:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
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
                type: object
                properties:
                  check:
                    type: string
                    enum:
                      - human-review
                      - appeal-path
                      - decision-monitoring
                      - data-review
                  when:
                    type: array
                    items:
                      type: string
                      enum:
                        - automatedDecision
                        - affectsPeople
                        - usesPersonalData
                    minItems: 1
                    maxItems: 3
                  anchor:
                    type: string
                    pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                required:
                  - check
                  - when
                  - anchor
                additionalProperties: false
              minItems: 1
              maxItems: 4
          required:
            - source
            - jurisdiction
            - rules
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - inventory
        - checklist
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        scope:
          type: object
          properties:
            projectId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            systemId:
              type: string
              pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - systemId
            - jurisdiction
          additionalProperties: false
        evidence:
          type: object
          properties:
            inventory:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            checklist:
              type: object
              properties:
                versionId:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - inventory
            - checklist
          additionalProperties: false
        matrix:
          type: array
          items:
            type: object
            properties:
              check:
                type: string
                enum:
                  - human-review
                  - appeal-path
                  - decision-monitoring
                  - data-review
              ruleAnchor:
                type: string
                pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
              status:
                type: string
                enum:
                  - out-of-supplied-scope
                  - applicability-unknown
                  - evidence-missing
                  - documented-gap
                  - documented-control
                  - conflicting-evidence
              evidenceAnchors:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
                maxItems: 20
            required:
              - check
              - ruleAnchor
              - status
              - evidenceAnchors
            additionalProperties: false
          maxItems: 4
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-checklist-only
        unknowns:
          type: array
          items:
            type: string
            enum:
              - human-review
              - appeal-path
              - decision-monitoring
              - data-review
          maxItems: 4
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - human-review
              - appeal-path
              - decision-monitoring
              - data-review
          maxItems: 4
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - resolve-missing-or-conflicting-evidence
              - review-documented-gaps
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allApplicableChecksEvaluable:
              type: boolean
          required:
            - overlayMatches
            - allApplicableChecksEvaluable
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - evidence
        - matrix
        - assumptions
        - unknowns
        - riskFlags
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S125 synthetic AI impact evidence review

Call assess(input) in scripts/assess.cjs with a synthetic system inventory and a supplied jurisdiction checklist.

Keep unknown applicability, missing evidence and conflicting evidence distinct.

Return a review-only matrix. Do not issue authorization or certify regulatory compliance.
