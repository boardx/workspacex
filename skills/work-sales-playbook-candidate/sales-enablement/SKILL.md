---
name: sales-enablement
version: 0.1.0
capability_id: WX-WORK-S037
metadata:
  work:
    stableId: S037
    evalSuiteId: S037
    domain: Sales & Revenue
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S037-sales-enablement.md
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
          const: offline-sales-playbook-coverage
        objections:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              segment:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              topic:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              rationaleRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - segment
              - topic
              - rationaleRef
            additionalProperties: false
          minItems: 1
          maxItems: 32
        plays:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              segment:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              topics:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                minItems: 1
                maxItems: 12
              materialRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - segment
              - topics
              - materialRef
            additionalProperties: false
          maxItems: 32
      required:
        - syntheticOnly
        - scope
        - objections
        - plays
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
              segment:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              topic:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              rationaleRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
              readyPlayIds:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 32
              missingMaterialPlayIds:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 32
              status:
                type: string
                enum:
                  - missing-objection-context
                  - needs-play
                  - needs-material
                  - ready-for-review
            required:
              - id
              - segment
              - topic
              - rationaleRef
              - readyPlayIds
              - missingMaterialPlayIds
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S037 offline sales playbook coverage

Call review(input) in scripts/review.cjs to match synthetic objections to declared training material.

Surface missing objection context or training material before human review.
