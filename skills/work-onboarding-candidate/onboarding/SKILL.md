---
name: onboarding
version: 0.1.0
capability_id: WX-WORK-S133
metadata:
  work:
    stableId: S133
    evalSuiteId: S133
    domain: People & HR
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S133-onboarding.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: human-resources/skills/onboarding/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: tuanductran/hr-skills
        path: skills/hr-onboarding/SKILL.md
        commit: 8b379bdc8c1c896651b9bf2e67b69a14f307fb65
        license: MIT
        strategy: reference-only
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
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            programId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-orientation-materials
          required:
            - projectId
            - programId
            - intent
          additionalProperties: false
        policy:
          type: object
          properties:
            sourceId:
              type: string
              minLength: 1
              maxLength: 100
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            anchor:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - sourceId
            - versionId
            - sha256
            - anchor
          additionalProperties: false
        requirements:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                enum:
                  - orientation-guide
                  - workspace-instructions
                  - training-outline
                  - support-directory
                  - feedback-guide
              phase:
                type: string
                enum:
                  - before-orientation
                  - orientation
                  - follow-up
              required:
                type: boolean
              stewardRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
            required:
              - slot
              - phase
              - required
              - stewardRef
            additionalProperties: false
          minItems: 1
          maxItems: 5
        materials:
          type: array
          items:
            type: object
            properties:
              materialId:
                type: string
                minLength: 1
                maxLength: 100
              slot:
                type: string
                enum:
                  - orientation-guide
                  - workspace-instructions
                  - training-outline
                  - support-directory
                  - feedback-guide
              source:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
              policy:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
              status:
                type: string
                enum:
                  - available-in-fixture
                  - pending-review
            required:
              - materialId
              - slot
              - source
              - policy
              - status
            additionalProperties: false
          maxItems: 20
      required:
        - syntheticOnly
        - scope
        - policy
        - requirements
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 160
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            programId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-synthetic-orientation-materials
          required:
            - projectId
            - programId
            - intent
          additionalProperties: false
        policy:
          type: object
          properties:
            sourceId:
              type: string
              minLength: 1
              maxLength: 100
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            anchor:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - sourceId
            - versionId
            - sha256
            - anchor
          additionalProperties: false
        phases:
          type: array
          items:
            type: object
            properties:
              phase:
                type: string
                enum:
                  - before-orientation
                  - orientation
                  - follow-up
              state:
                type: string
                enum:
                  - materials-ready-for-review
                  - materials-held
                  - prior-phase-held
              checks:
                type: array
                items:
                  type: object
                  properties:
                    slot:
                      type: string
                      enum:
                        - orientation-guide
                        - workspace-instructions
                        - training-outline
                        - support-directory
                        - feedback-guide
                    phase:
                      type: string
                      enum:
                        - before-orientation
                        - orientation
                        - follow-up
                    required:
                      type: boolean
                    stewardRef:
                      anyOf:
                        - type: string
                          minLength: 1
                          maxLength: 100
                        - type: "null"
                    result:
                      type: string
                      enum:
                        - available-for-review
                        - missing-current-material
                        - pending-review
                        - conflicting-materials
                        - steward-unknown
                    matched:
                      type: array
                      items:
                        type: object
                        properties:
                          materialId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          slot:
                            type: string
                            enum:
                              - orientation-guide
                              - workspace-instructions
                              - training-outline
                              - support-directory
                              - feedback-guide
                          source:
                            type: object
                            properties:
                              sourceId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              versionId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              sha256:
                                type: string
                                pattern: ^[a-f0-9]{64}$
                              anchor:
                                type: string
                                minLength: 1
                                maxLength: 100
                            required:
                              - sourceId
                              - versionId
                              - sha256
                              - anchor
                            additionalProperties: false
                          policy:
                            type: object
                            properties:
                              sourceId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              versionId:
                                type: string
                                minLength: 1
                                maxLength: 100
                              sha256:
                                type: string
                                pattern: ^[a-f0-9]{64}$
                              anchor:
                                type: string
                                minLength: 1
                                maxLength: 100
                            required:
                              - sourceId
                              - versionId
                              - sha256
                              - anchor
                            additionalProperties: false
                          status:
                            type: string
                            enum:
                              - available-in-fixture
                              - pending-review
                        required:
                          - materialId
                          - slot
                          - source
                          - policy
                          - status
                        additionalProperties: false
                      maxItems: 20
                    staleMaterialIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                      maxItems: 20
                  required:
                    - slot
                    - phase
                    - required
                    - stewardRef
                    - result
                    - matched
                    - staleMaterialIds
                  additionalProperties: false
                minItems: 1
                maxItems: 5
            required:
              - phase
              - state
              - checks
            additionalProperties: false
          minItems: 1
          maxItems: 3
        unusedMaterialIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          maxItems: 20
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-orientation-program-only
        validation:
          type: string
          const: matched-policy-versions-and-material-slots
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: orientation-materials-only
        recommendation:
          type: string
          const: review-material-and-steward-gaps
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - policy
        - phases
        - unusedMaterialIds
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S133 synthetic orientation material review

Validate a bounded synthetic program fixture and call prepareOrientationMaterials(input) in scripts/review.cjs.

Review material and steward gaps against the exact declared policy, including dependencies between phases.

Return a checklist only. Do not make employment decisions, provision accounts, schedule or contact participants.
