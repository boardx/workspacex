---
name: content-creation
version: 0.1.0
capability_id: WX-WORK-S043
metadata:
  work:
    stableId: S043
    evalSuiteId: S043
    domain: Marketing & Growth
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S043-content-creation.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: coreyhaines31/marketingskills
        path: skills/content-strategy/SKILL.md
        commit: 2bf95edb4ebd37198ab7fd18b99ba95c2145ec64
        license: MIT
        strategy: reference-only
        copied: false
      - repo: AgriciDaniel/claude-seo
        path: skills/seo-content/SKILL.md
        commit: 5d7d85ef32ade08dd4265cb678af8357ca6e6098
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
            briefId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: assemble-synthetic-long-form-draft
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        subjectLabel:
          type: string
          minLength: 1
          maxLength: 100
        outline:
          type: array
          items:
            type: object
            properties:
              sectionId:
                type: string
                minLength: 1
                maxLength: 100
              role:
                type: string
                enum:
                  - overview
                  - process
                  - checklist
                  - limits
              requiredPointIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                minItems: 1
                maxItems: 8
            required:
              - sectionId
              - role
              - requiredPointIds
            additionalProperties: false
          minItems: 2
          maxItems: 4
        materials:
          type: array
          items:
            type: object
            properties:
              materialId:
                type: string
                minLength: 1
                maxLength: 100
              pointId:
                type: string
                minLength: 1
                maxLength: 100
              state:
                type: string
                enum:
                  - available-for-draft
                  - unresolved
              excerpt:
                type: string
                minLength: 1
                maxLength: 600
                pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
              sourceText:
                type: string
                minLength: 1
                maxLength: 4000
              offset:
                type: integer
                minimum: 0
                maximum: 3999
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
              - materialId
              - pointId
              - state
              - excerpt
              - sourceText
              - offset
              - source
            additionalProperties: false
          maxItems: 48
      required:
        - syntheticOnly
        - scope
        - subjectLabel
        - outline
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            briefId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: assemble-synthetic-long-form-draft
            locale:
              type: string
              const: en-US
          required:
            - projectId
            - briefId
            - intent
            - locale
          additionalProperties: false
        subjectLabel:
          type: string
          minLength: 1
          maxLength: 100
        state:
          type: string
          enum:
            - draft-for-review
            - partial-draft-for-review
            - evidence-needed
        sections:
          type: array
          items:
            type: object
            properties:
              sectionId:
                type: string
                minLength: 1
                maxLength: 100
              role:
                type: string
                enum:
                  - overview
                  - process
                  - checklist
                  - limits
              requiredPointIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                minItems: 1
                maxItems: 8
              heading:
                type: string
                enum:
                  - Overview
                  - Process
                  - Checklist
                  - Limits
              coverage:
                type: array
                items:
                  type: object
                  properties:
                    pointId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    state:
                      type: string
                      enum:
                        - ready
                        - missing-evidence
                        - unresolved-evidence
                        - conflicting-evidence
                    provenance:
                      type: array
                      items:
                        type: object
                        properties:
                          materialId:
                            type: string
                            minLength: 1
                            maxLength: 100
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
                          - materialId
                          - source
                        additionalProperties: false
                      maxItems: 48
                  required:
                    - pointId
                    - state
                    - provenance
                  additionalProperties: false
                minItems: 1
                maxItems: 8
              paragraphs:
                anyOf:
                  - type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 600
                      pattern: ^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$
                    minItems: 1
                    maxItems: 8
                  - type: "null"
            required:
              - sectionId
              - role
              - requiredPointIds
              - heading
              - coverage
              - paragraphs
            additionalProperties: false
          minItems: 2
          maxItems: 4
        unusedMaterialIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          maxItems: 48
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-outline-and-literal-source-materials
        validation:
          type: string
          const: checked-outline-coverage-and-verbatim-evidence
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: draft-not-approved
        recommendation:
          type: string
          const: review-sections-and-resolve-gaps
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - subjectLabel
        - state
        - sections
        - unusedMaterialIds
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S043 synthetic long-form draft

Validate bounded synthetic outline and source fixtures and call assembleContentDraft(input) in scripts/assemble.cjs.

Keep evidence coverage, source excerpts and section gaps separate.

Return a human review draft only. Do not generate unsupported claims, publish, schedule or contact a provider.
