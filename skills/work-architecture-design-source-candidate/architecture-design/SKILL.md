---
name: architecture-design
version: 0.2.0
capability_id: WX-WORK-S173
metadata:
  work:
    stableId: S173
    evalSuiteId: S173
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S173-architecture-design.md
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
          minLength: 1
          maxLength: 200
        components:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              responsibility:
                type: string
                enum:
                  - interface
                  - application
                  - storage
                  - integration
                  - background-job
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - responsibility
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 30
        dependencies:
          type: array
          items:
            type: object
            properties:
              dependent:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              prerequisite:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - dependent
              - prerequisite
              - evidenceRef
            additionalProperties: false
          maxItems: 60
        source:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 160
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            artifactId:
              type: string
              minLength: 1
              maxLength: 160
          required:
            - versionId
            - sha256
            - projectId
            - artifactId
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - components
        - dependencies
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-architecture-dependency-draft
        validation:
          type: string
          enum:
            - ready-for-review
            - needs-resolution
        components:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              responsibility:
                type: string
                enum:
                  - interface
                  - application
                  - storage
                  - integration
                  - background-job
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - id
              - responsibility
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 30
        dependencies:
          type: array
          items:
            type: object
            properties:
              dependent:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              prerequisite:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - dependent
              - prerequisite
              - evidenceRef
            additionalProperties: false
          maxItems: 60
        prerequisiteLayers:
          type: array
          items:
            type: array
            items:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            minItems: 1
            maxItems: 30
          maxItems: 30
        risks:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  code:
                    type: string
                    const: unmapped-dependency
                  dependent:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  prerequisite:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                required:
                  - code
                  - dependent
                  - prerequisite
                additionalProperties: false
              - type: object
                properties:
                  code:
                    type: string
                    const: dependency-cycle-or-blocked
                  componentIds:
                    type: array
                    items:
                      type: string
                      pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                    minItems: 1
                    maxItems: 30
                required:
                  - code
                  - componentIds
                additionalProperties: false
              - type: object
                properties:
                  code:
                    type: string
                    const: component-evidence-missing
                  componentId:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                required:
                  - code
                  - componentId
                additionalProperties: false
              - type: object
                properties:
                  code:
                    type: string
                    const: dependency-evidence-missing
                  dependent:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  prerequisite:
                    type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                required:
                  - code
                  - dependent
                  - prerequisite
                additionalProperties: false
          maxItems: 151
        requiresHumanReview:
          type: boolean
          const: true
        source:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 160
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            artifactId:
              type: string
              minLength: 1
              maxLength: 160
          required:
            - versionId
            - sha256
            - projectId
            - artifactId
          additionalProperties: false
      required:
        - scope
        - validation
        - components
        - dependencies
        - prerequisiteLayers
        - risks
        - requiresHumanReview
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S173 software dependency architecture draft

The worker passes current authorized synthetic project architecture graph bytes to scripts/design.cjs.

Retain component evidence, derive prerequisite layers, and flag missing endpoints or cyclic dependencies for review.
