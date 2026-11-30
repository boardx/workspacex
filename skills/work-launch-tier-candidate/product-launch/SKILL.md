---
name: product-launch
version: 1.0.1
capability_id: WX-WORK-S073
metadata:
  work:
    stableId: S073
    evalSuiteId: S073
    domain: Product
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S073-product-launch.md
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
        launchLabel:
          type: string
          minLength: 1
          maxLength: 300
        changes:
          type: array
          items:
            type: object
            properties:
              changeId:
                type: string
                minLength: 1
                maxLength: 120
              refId:
                type: string
                minLength: 1
                maxLength: 120
              userFacing:
                type: boolean
            required:
              - changeId
              - refId
              - userFacing
            additionalProperties: false
          minItems: 1
          maxItems: 30
        dimensions:
          type: object
          properties:
            reach:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            monetization:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            migration:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            regulatory:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            reasons:
              type: object
              properties:
                reach:
                  type: string
                  minLength: 1
                  maxLength: 300
                monetization:
                  type: string
                  minLength: 1
                  maxLength: 300
                migration:
                  type: string
                  minLength: 1
                  maxLength: 300
                regulatory:
                  type: string
                  minLength: 1
                  maxLength: 300
              required:
                - reach
                - monetization
                - migration
                - regulatory
              additionalProperties: false
          required:
            - reach
            - monetization
            - migration
            - regulatory
            - reasons
          additionalProperties: false
      required:
        - syntheticOnly
        - launchLabel
        - changes
        - dimensions
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-tier-review
        launchLabel:
          type: string
          minLength: 1
          maxLength: 300
        tier:
          type: number
          enum:
            - 1
            - 2
            - 3
            - 4
        tierTrace:
          type: object
          properties:
            reach:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            monetization:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            migration:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            regulatory:
              type: number
              enum:
                - 0
                - 1
                - 2
                - 3
            total:
              type: integer
              minimum: 0
              maximum: 12
          required:
            - reach
            - monetization
            - migration
            - regulatory
            - total
          additionalProperties: false
        tierChangeIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
          maxItems: 30
        excludedInternalChangeIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
          maxItems: 30
        unresolvedHighTierGates:
          type: array
          items:
            type: object
            properties:
              gateId:
                type: string
                enum:
                  - G-POSITIONING
                  - G-SUPPORT
                  - G-ROLLBACK
              status:
                type: string
                const: blocked
            required:
              - gateId
              - status
            additionalProperties: false
          maxItems: 3
        readiness:
          type: string
          const: not-evaluated
      required:
        - mode
        - launchLabel
        - tier
        - tierTrace
        - tierChangeIds
        - excludedInternalChangeIds
        - unresolvedHighTierGates
        - readiness
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S073 synthetic product launch tier review

Validate the structured synthetic fixture and call classify(input) in scripts/tier.cjs.

Use four explicitly bounded synthetic dimensions to calculate the tier. Exclude internal-only changes and show high-tier evidence gaps.

The result is a classification preview. It does not certify gates or readiness, publish, or trigger any rollout or communication.
