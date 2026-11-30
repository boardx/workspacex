---
name: business-model-analysis
version: 1.0.1
capability_id: WX-WORK-S199
metadata:
  work:
    stableId: S199
    evalSuiteId: S199
    domain: Executive
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S199-business-model-analysis.md
        commit: f8ced9185840656a825185d21b778c2d77b95da9
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        compatibility:
          type: string
          const: S199-synthetic-canvas-v1
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: decompose
        subject:
          type: object
          properties:
            name:
              type: string
              minLength: 1
              maxLength: 500
            kind:
              type: string
              enum:
                - existing-business
                - product-line
                - proposed-venture
          required:
            - name
            - kind
          additionalProperties: false
        sources:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - document
                  - interview-summary
                  - financial-extract
                  - s167-output
                  - s008-output
                  - s013-output
              ref:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              asOf:
                type: string
                format: date
            required:
              - kind
              - ref
              - asOf
            additionalProperties: false
          maxItems: 30
        statements:
          type: array
          items:
            type: object
            properties:
              element:
                type: string
                enum:
                  - customer-segments
                  - value-propositions
                  - channels
                  - customer-relationships
                  - revenue-streams
                  - key-resources
                  - key-activities
                  - key-partners
                  - cost-structure
              statement:
                type: string
                minLength: 1
                maxLength: 500
              sourceRef:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
            required:
              - element
              - statement
            additionalProperties: false
          maxItems: 60
      required:
        - compatibility
        - syntheticOnly
        - mode
        - subject
        - sources
        - statements
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            mode:
              type: string
              const: decompose
            status:
              type: string
              const: provisional
            sensitivity:
              type: string
              const: exec-confidential
            subject:
              type: object
              properties:
                name:
                  type: string
                  minLength: 1
                  maxLength: 500
                kind:
                  type: string
                  enum:
                    - existing-business
                    - product-line
                    - proposed-venture
              required:
                - name
                - kind
              additionalProperties: false
            canvas:
              type: array
              items:
                type: object
                properties:
                  element:
                    type: string
                    enum:
                      - customer-segments
                      - value-propositions
                      - channels
                      - customer-relationships
                      - revenue-streams
                      - key-resources
                      - key-activities
                      - key-partners
                      - cost-structure
                  entries:
                    type: array
                    items:
                      anyOf:
                        - type: object
                          properties:
                            evidenceState:
                              type: string
                              const: stated
                            statement:
                              type: string
                              minLength: 1
                              maxLength: 500
                            sourceRef:
                              type: string
                              pattern: ^[A-Za-z0-9_-]{1,100}$
                          required:
                            - evidenceState
                            - statement
                          additionalProperties: false
                        - type: object
                          properties:
                            evidenceState:
                              type: string
                              const: missing
                            statement:
                              type: "null"
                          required:
                            - evidenceState
                            - statement
                          additionalProperties: false
                    minItems: 1
                    maxItems: 60
                required:
                  - element
                  - entries
                additionalProperties: false
              minItems: 9
              maxItems: 9
            unmappedSourceRefs:
              type: array
              items:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              maxItems: 30
            limitations:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: string
                  const: source-claims-unverified
                - type: string
                  const: unit-economics-not-evaluated
          required:
            - ok
            - mode
            - status
            - sensitivity
            - subject
            - canvas
            - unmappedSourceRefs
            - limitations
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              const: BMODEL_INPUT_INVALID
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S199 bounded business model decomposition

Call decompose(input) in scripts/decompose.cjs for a structured synthetic nine-element canvas.

Treat supplied statements as stated even when a reference is provided. Report absent elements and unmapped references.

Provisional confidential worksheet only. No finance read, unit economics, accounting judgment, or business recommendation.
