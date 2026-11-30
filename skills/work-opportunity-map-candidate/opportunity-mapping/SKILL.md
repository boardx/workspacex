---
name: opportunity-mapping
version: 1.0.1
capability_id: WX-WORK-S065
metadata:
  work:
    stableId: S065
    evalSuiteId: S065
    domain: Product & Design
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S065-opportunity-mapping.md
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
        outcome:
          anyOf:
            - type: object
              properties:
                actor:
                  type: string
                  minLength: 1
                  maxLength: 400
                  pattern: \S
                behavior:
                  type: string
                  minLength: 1
                  maxLength: 400
                  pattern: \S
                direction:
                  type: string
                  enum:
                    - increase
                    - decrease
              required:
                - actor
                - behavior
                - direction
              additionalProperties: false
            - type: "null"
        seeds:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    type: string
                    const: need
                  id:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  text:
                    type: string
                    minLength: 1
                    maxLength: 400
                    pattern: \S
                required:
                  - kind
                  - id
                  - text
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: solution
                  id:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                  text:
                    type: string
                    minLength: 1
                    maxLength: 400
                    pattern: \S
                  addressesNeedId:
                    type: string
                    minLength: 1
                    maxLength: 120
                    pattern: \S
                required:
                  - kind
                  - id
                  - text
                  - addressesNeedId
                additionalProperties: false
          maxItems: 15
      required:
        - syntheticOnly
        - outcome
        - seeds
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: assumption-seed-review
        root:
          anyOf:
            - type: object
              properties:
                status:
                  type: string
                  const: anchored
                source:
                  type: string
                  const: caller-outcome
                outcome:
                  type: object
                  properties:
                    actor:
                      type: string
                      minLength: 1
                      maxLength: 400
                      pattern: \S
                    behavior:
                      type: string
                      minLength: 1
                      maxLength: 400
                      pattern: \S
                    direction:
                      type: string
                      enum:
                        - increase
                        - decrease
                  required:
                    - actor
                    - behavior
                    - direction
                  additionalProperties: false
              required:
                - status
                - source
                - outcome
              additionalProperties: false
            - type: object
              properties:
                status:
                  type: string
                  const: unanchored
              required:
                - status
              additionalProperties: false
        opportunities:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              origin:
                type: string
                const: assumption
            required:
              - id
              - text
              - origin
            additionalProperties: false
          maxItems: 15
        solutions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              text:
                type: string
                minLength: 1
                maxLength: 400
                pattern: \S
              addressesNeedId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              origin:
                type: string
                const: reclassified-from-opportunity
            required:
              - id
              - text
              - addressesNeedId
              - origin
            additionalProperties: false
          maxItems: 15
        decision:
          type: object
          properties:
            status:
              type: string
              const: insufficient-evidence
            proposedTarget:
              type: "null"
          required:
            - status
            - proposedTarget
          additionalProperties: false
        handoff:
          type: object
          properties: {}
          additionalProperties: false
      required:
        - mode
        - root
        - opportunities
        - solutions
        - decision
        - handoff
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S065 synthetic assumption seed review

Validate the structured synthetic fixture and call mapSeeds(input) in scripts/map.cjs.

Keep explicitly typed solution seeds separate from needs, and link them only to a declared need.

All needs remain assumptions. This slice neither classifies free text nor retrieves evidence, evaluates solutions, chooses targets, or produces a handoff.
