---
name: product-brainstorming
version: 1.0.1
capability_id: WX-WORK-S066
metadata:
  work:
    stableId: S066
    evalSuiteId: S066
    domain: Product
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S066-product-brainstorming.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
      - zh-CN
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: diverge-only
        constraints:
          type: array
          items:
            type: object
            properties:
              constraintId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              kind:
                type: string
                enum:
                  - hard
                  - soft
              description:
                type: string
                minLength: 1
                maxLength: 500
                pattern: \S
            required:
              - constraintId
              - kind
              - description
            additionalProperties: false
          maxItems: 20
        ideas:
          type: array
          items:
            type: object
            properties:
              ideaId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              text:
                type: string
                minLength: 1
                maxLength: 500
                pattern: \S
              conflictIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                  pattern: ^[a-zA-Z0-9_-]+$
                maxItems: 20
            required:
              - ideaId
              - text
              - conflictIds
            additionalProperties: false
          minItems: 1
          maxItems: 40
      required:
        - syntheticOnly
        - mode
        - constraints
        - ideas
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: diverge-only
        pool:
          type: array
          items:
            type: object
            properties:
              ideaId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              text:
                type: string
                minLength: 1
                maxLength: 500
                pattern: \S
              grounding:
                type: string
                const: speculative
            required:
              - ideaId
              - text
              - grounding
            additionalProperties: false
          maxItems: 40
        parked:
          type: array
          items:
            type: object
            properties:
              ideaId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              reason:
                type: string
                const: hard-constraint
              hardConstraintIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                  pattern: ^[a-zA-Z0-9_-]+$
                minItems: 1
                maxItems: 20
            required:
              - ideaId
              - reason
              - hardConstraintIds
            additionalProperties: false
          maxItems: 40
        deferredSoftChecks:
          type: array
          items:
            type: object
            properties:
              ideaId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              constraintIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                  pattern: ^[a-zA-Z0-9_-]+$
                minItems: 1
                maxItems: 20
            required:
              - ideaId
              - constraintIds
            additionalProperties: false
          maxItems: 40
        shortlist:
          type: array
          items:
            not: {}
          maxItems: 0
      required:
        - mode
        - pool
        - parked
        - deferredSoftChecks
        - shortlist
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S066 synthetic idea constraint screening

Validate the structured synthetic fixture and call screen(input) in scripts/screen.cjs.

Use explicit fixture-linked constraints. Park hard conflicts during divergence and defer soft checks without ranking or choosing any idea.

This preview does not infer legal restrictions, verify independent evidence, generate new ideas, or produce a shortlist.
