---
name: system-design
version: 0.2.0
capability_id: WX-WORK-S174
metadata:
  work:
    stableId: S174
    evalSuiteId: S174
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S174-system-design.md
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
          maxLength: 180
        requirements:
          type: array
          items:
            type: object
            properties:
              requirementId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              statement:
                type: string
                minLength: 1
                maxLength: 240
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - requirementId
              - statement
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 20
        interfaces:
          type: array
          items:
            type: object
            properties:
              interfaceId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              consumer:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              provider:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              contractRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              effect:
                type: string
                enum:
                  - read
                  - write
                  - unknown
            required:
              - interfaceId
              - consumer
              - provider
              - contractRef
              - effect
            additionalProperties: false
          maxItems: 30
        mappings:
          type: array
          items:
            type: object
            properties:
              requirementId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              interfaceId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              rationaleRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - requirementId
              - interfaceId
              - rationaleRef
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
        - requirements
        - interfaces
        - mappings
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-system-design-draft
        intent:
          type: string
          minLength: 1
          maxLength: 180
        requirements:
          type: array
          items:
            type: object
            properties:
              requirementId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              statement:
                type: string
                minLength: 1
                maxLength: 240
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              interfaceIds:
                type: array
                items:
                  type: string
                  pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                maxItems: 30
              blockers:
                type: array
                items:
                  type: string
                  enum:
                    - missing-requirement-evidence
                    - no-interface-mapping
                    - unresolved-interface
                maxItems: 3
            required:
              - requirementId
              - statement
              - evidenceRef
              - interfaceIds
              - blockers
            additionalProperties: false
          minItems: 1
          maxItems: 20
        interfaces:
          type: array
          items:
            type: object
            properties:
              interfaceId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              consumer:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              provider:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              contractRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              effect:
                type: string
                enum:
                  - read
                  - write
                  - unknown
              requirementIds:
                type: array
                items:
                  type: string
                  pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                maxItems: 20
              blockers:
                type: array
                items:
                  type: string
                  enum:
                    - missing-interface-contract
                    - unknown-effect
                    - no-requirement-mapping
                maxItems: 3
            required:
              - interfaceId
              - consumer
              - provider
              - contractRef
              - effect
              - requirementIds
              - blockers
            additionalProperties: false
          maxItems: 30
        mappings:
          type: array
          items:
            type: object
            properties:
              requirementId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              interfaceId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              rationaleRef:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              status:
                type: string
                enum:
                  - documented
                  - missing-rationale
                  - unresolved-reference
            required:
              - requirementId
              - interfaceId
              - rationaleRef
              - status
            additionalProperties: false
          maxItems: 60
        validation:
          type: string
          enum:
            - ready-for-review
            - needs-resolution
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
        - intent
        - requirements
        - interfaces
        - mappings
        - validation
        - requiresHumanReview
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S174 software system documentation draft

The worker passes an authorized current synthetic interface design to scripts/document.cjs.

Preserve requirement-to-interface traceability and report missing contract, evidence or effect for human review.
