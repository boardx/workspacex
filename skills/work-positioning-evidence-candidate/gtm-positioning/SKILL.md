---
name: gtm-positioning
version: 0.1.0
capability_id: WX-WORK-S040
metadata:
  work:
    stableId: S040
    evalSuiteId: S040
    domain: Marketing & Growth
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S040-gtm-positioning.md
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
          const: offline-positioning-evidence
        proposals:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              audience:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              benefit:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              alternative:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
            required:
              - id
              - audience
              - benefit
              - alternative
            additionalProperties: false
          minItems: 1
          maxItems: 24
        citations:
          type: array
          items:
            type: object
            properties:
              proposalId:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              audience:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              benefit:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              alternative:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              ref:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              relation:
                type: string
                enum:
                  - supports
                  - contradicts
            required:
              - proposalId
              - audience
              - benefit
              - alternative
              - ref
              - relation
            additionalProperties: false
          maxItems: 80
      required:
        - syntheticOnly
        - scope
        - proposals
        - citations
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
              audience:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              benefit:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              alternative:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              state:
                type: string
                enum:
                  - needs-evidence
                  - contradicted
                  - mixed-evidence
                  - ready-for-review
              supportingRefs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 80
              contradictingRefs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 80
            required:
              - id
              - audience
              - benefit
              - alternative
              - state
              - supportingRefs
              - contradictingRefs
            additionalProperties: false
          minItems: 1
          maxItems: 24
        unalignedRefs:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 80
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - unalignedRefs
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S040 offline positioning evidence review

Call evaluate(input) in scripts/evaluate.cjs to reconcile explicitly attributed synthetic positioning evidence.

Preserve contrary and unaligned evidence. The draft does not approve claims.
