---
name: connector-builder
version: 0.1.0
capability_id: WX-WORK-S184
metadata:
  work:
    stableId: S184
    evalSuiteId: S184
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S184-connector-builder.md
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
          const: contract-documentation
        sources:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              type:
                type: string
                enum:
                  - text
                  - integer
                  - boolean
                  - unknown
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - name
              - type
              - evidenceRef
            additionalProperties: false
          maxItems: 30
        destinations:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              type:
                type: string
                enum:
                  - text
                  - integer
                  - boolean
                  - unknown
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              required:
                type: boolean
            required:
              - name
              - type
              - evidenceRef
              - required
            additionalProperties: false
          minItems: 1
          maxItems: 30
        mappings:
          type: array
          items:
            type: object
            properties:
              from:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              to:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            required:
              - from
              - to
            additionalProperties: false
          maxItems: 30
      required:
        - syntheticOnly
        - scope
        - sources
        - destinations
        - mappings
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-connector-contract-draft
        destinations:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              type:
                type: string
                enum:
                  - text
                  - integer
                  - boolean
                  - unknown
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              required:
                type: boolean
              source:
                anyOf:
                  - type: object
                    properties:
                      name:
                        type: string
                        pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                      type:
                        type: string
                        enum:
                          - text
                          - integer
                          - boolean
                          - unknown
                      evidenceRef:
                        anyOf:
                          - type: string
                            pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                          - type: "null"
                    required:
                      - name
                      - type
                      - evidenceRef
                    additionalProperties: false
                  - type: "null"
              sourceFieldName:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              status:
                type: string
                enum:
                  - documented
                  - missing-required-mapping
                  - optional-unmapped
                  - unknown-source
                  - unknown-type
                  - type-mismatch
                  - missing-evidence
            required:
              - name
              - type
              - evidenceRef
              - required
              - source
              - sourceFieldName
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 30
        status:
          type: string
          enum:
            - ready-for-review
            - needs-resolution
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - scope
        - destinations
        - status
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S184 static connector contract documentation

Call document(input) in scripts/document.cjs with bounded synthetic input and output field declarations.

Report declared mappings, evidence gaps and type mismatches as draft documentation.
