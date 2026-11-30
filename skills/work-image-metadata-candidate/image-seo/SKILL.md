---
name: image-seo
version: 0.1.0
capability_id: WX-WORK-S052
metadata:
  work:
    stableId: S052
    evalSuiteId: S052
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S052-image-seo.md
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
          const: offline-image-metadata
        images:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              role:
                type: string
                enum:
                  - decorative
                  - informative
              alt:
                anyOf:
                  - type: string
                    maxLength: 250
                  - type: "null"
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              payloadBytes:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 100000000
                  - type: "null"
            required:
              - id
              - role
              - alt
              - evidenceRef
              - payloadBytes
            additionalProperties: false
          minItems: 1
          maxItems: 40
        maxPayloadBytes:
          type: integer
          minimum: 1
          maximum: 100000000
      required:
        - syntheticOnly
        - scope
        - images
        - maxPayloadBytes
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        findings:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              text:
                type: string
                enum:
                  - unknown
                  - appropriate-form
                  - informative-alt-missing
                  - decorative-alt-nonempty
              payload:
                type: string
                enum:
                  - unknown
                  - within-budget
                  - above-budget
            required:
              - id
              - evidenceRef
              - text
              - payload
            additionalProperties: false
          minItems: 1
          maxItems: 40
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S052 offline image metadata review

Call review(input) in scripts/review.cjs to check synthetic image alt attributes and payload budgets.

Retain unknown observations for a human reviewer.
