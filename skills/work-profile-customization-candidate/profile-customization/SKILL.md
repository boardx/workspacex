---
name: profile-customization
version: 0.1.0
capability_id: WX-WORK-S002
metadata:
  work:
    stableId: S002
    evalSuiteId: S002
    domain: Shared / Universal
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S002-profile-customization.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: small-business/skills/smb-onboard/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: alirezarezvani/claude-skills
        path: product-team/skills/ux-researcher-designer/SKILL.md
        commit: b0f2dfc1c27038155a910f7bc045d68b6e583a93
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
            profileId:
              type: string
              pattern: ^fixture-profile-[1-9]\d{0,7}$
            intent:
              type: string
              const: review-synthetic-presentation-preferences
          required:
            - projectId
            - profileId
            - intent
          additionalProperties: false
        baseline:
          type: object
          properties:
            ref:
              type: object
              properties:
                profileId:
                  type: string
                  pattern: ^fixture-profile-[1-9]\d{0,7}$
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - profileId
                - versionId
                - sha256
              additionalProperties: false
            preferences:
              type: array
              items:
                anyOf:
                  - type: object
                    properties:
                      field:
                        type: string
                        const: response-language
                      current:
                        anyOf:
                          - type: string
                            enum:
                              - en-US
                              - zh-CN
                          - type: "null"
                    required:
                      - field
                      - current
                    additionalProperties: false
                  - type: object
                    properties:
                      field:
                        type: string
                        const: response-detail
                      current:
                        anyOf:
                          - type: string
                            enum:
                              - concise
                              - standard
                              - detailed
                          - type: "null"
                    required:
                      - field
                      - current
                    additionalProperties: false
                  - type: object
                    properties:
                      field:
                        type: string
                        const: date-display
                      current:
                        anyOf:
                          - type: string
                            enum:
                              - iso
                              - month-first
                              - day-first
                          - type: "null"
                    required:
                      - field
                      - current
                    additionalProperties: false
              maxItems: 3
          required:
            - ref
            - preferences
          additionalProperties: false
        request:
          type: object
          properties:
            against:
              type: object
              properties:
                profileId:
                  type: string
                  pattern: ^fixture-profile-[1-9]\d{0,7}$
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - profileId
                - versionId
                - sha256
              additionalProperties: false
            preferences:
              type: array
              items:
                anyOf:
                  - type: object
                    properties:
                      field:
                        type: string
                        const: response-language
                      proposed:
                        type: string
                        enum:
                          - en-US
                          - zh-CN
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
                    required:
                      - field
                      - proposed
                      - source
                    additionalProperties: false
                  - type: object
                    properties:
                      field:
                        type: string
                        const: response-detail
                      proposed:
                        type: string
                        enum:
                          - concise
                          - standard
                          - detailed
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
                    required:
                      - field
                      - proposed
                      - source
                    additionalProperties: false
                  - type: object
                    properties:
                      field:
                        type: string
                        const: date-display
                      proposed:
                        type: string
                        enum:
                          - iso
                          - month-first
                          - day-first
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
                    required:
                      - field
                      - proposed
                      - source
                    additionalProperties: false
              minItems: 1
              maxItems: 3
          required:
            - against
            - preferences
          additionalProperties: false
      required:
        - syntheticOnly
        - scope
        - baseline
        - request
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
            profileId:
              type: string
              pattern: ^fixture-profile-[1-9]\d{0,7}$
            intent:
              type: string
              const: review-synthetic-presentation-preferences
          required:
            - projectId
            - profileId
            - intent
          additionalProperties: false
        baselineRef:
          type: object
          properties:
            profileId:
              type: string
              pattern: ^fixture-profile-[1-9]\d{0,7}$
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - profileId
            - versionId
            - sha256
          additionalProperties: false
        state:
          type: string
          enum:
            - draft-for-review
            - prior-values-needed
            - no-change
        preferences:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  field:
                    type: string
                    const: response-language
                  proposed:
                    type: string
                    enum:
                      - en-US
                      - zh-CN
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
                  current:
                    anyOf:
                      - type: string
                        enum:
                          - en-US
                          - zh-CN
                      - type: "null"
                  status:
                    type: string
                    enum:
                      - change-proposed
                      - unchanged
                      - prior-value-unknown
                      - field-not-in-snapshot
                required:
                  - field
                  - proposed
                  - source
                  - current
                  - status
                additionalProperties: false
              - type: object
                properties:
                  field:
                    type: string
                    const: response-detail
                  proposed:
                    type: string
                    enum:
                      - concise
                      - standard
                      - detailed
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
                  current:
                    anyOf:
                      - type: string
                        enum:
                          - concise
                          - standard
                          - detailed
                      - type: "null"
                  status:
                    type: string
                    enum:
                      - change-proposed
                      - unchanged
                      - prior-value-unknown
                      - field-not-in-snapshot
                required:
                  - field
                  - proposed
                  - source
                  - current
                  - status
                additionalProperties: false
              - type: object
                properties:
                  field:
                    type: string
                    const: date-display
                  proposed:
                    type: string
                    enum:
                      - iso
                      - month-first
                      - day-first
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
                  current:
                    anyOf:
                      - type: string
                        enum:
                          - iso
                          - month-first
                          - day-first
                      - type: "null"
                  status:
                    type: string
                    enum:
                      - change-proposed
                      - unchanged
                      - prior-value-unknown
                      - field-not-in-snapshot
                required:
                  - field
                  - proposed
                  - source
                  - current
                  - status
                additionalProperties: false
          minItems: 1
          maxItems: 3
        validation:
          type: string
          const: checked-exact-baseline-and-presentation-fields
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-presentation-preferences-only
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: not-a-profile-update
        recommendation:
          type: string
          const: review-exact-preference-diff
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - baselineRef
        - state
        - preferences
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S002 synthetic presentation preference draft

Validate bounded synthetic snapshots and call draftProfilePresentation(input) in scripts/summarize.cjs.

Keep absent or unknown prior values separate from proposed changes and no-ops.

Return a human-review difference report only. Never modify a profile, permission, identity or account.
