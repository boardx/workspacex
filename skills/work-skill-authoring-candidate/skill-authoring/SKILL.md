---
name: skill-authoring
version: 0.1.0
capability_id: WX-WORK-S182
metadata:
  work:
    stableId: S182
    evalSuiteId: S182
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S182-skill-authoring.md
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
          maxLength: 240
        scope:
          type: string
          const: offline-review-draft
        proposedId:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        requiredInputs:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 32
        outputs:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 32
        requiredCapabilities:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
          maxItems: 32
        checks:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - normal
                  - missing-required-input
                  - denied
              ref:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
            required:
              - kind
              - ref
            additionalProperties: false
          maxItems: 32
      required:
        - syntheticOnly
        - intent
        - scope
        - proposedId
        - requiredInputs
        - outputs
        - requiredCapabilities
        - checks
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        proposedId:
          type: string
          pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
        intent:
          type: string
          minLength: 1
          maxLength: 240
        status:
          type: string
          enum:
            - ready-for-review
            - needs-resolution
        gaps:
          type: array
          items:
            type: string
            enum:
              - no-required-input
              - no-output
              - no-required-capability
              - no-normal-check
              - no-missing-input-check
              - no-denial-check
          maxItems: 6
        specification:
          type: object
          properties:
            requiredInputs:
              type: array
              items:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              maxItems: 32
            outputs:
              type: array
              items:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              maxItems: 32
            requiredCapabilities:
              type: array
              items:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              maxItems: 32
          required:
            - requiredInputs
            - outputs
            - requiredCapabilities
          additionalProperties: false
        checkReferences:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - normal
                  - missing-required-input
                  - denied
              ref:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
            required:
              - kind
              - ref
            additionalProperties: false
          maxItems: 32
        humanReviewRequired:
          type: boolean
          const: true
        checksExecuted:
          type: boolean
          const: false
      required:
        - proposedId
        - intent
        - status
        - gaps
        - specification
        - checkReferences
        - humanReviewRequired
        - checksExecuted
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S182 offline Skill specification review

Call review(input) in scripts/review.cjs to inspect a structured synthetic Skill proposal.

Return the proposed contract and missing review checks. The method never executes the proposed Skill or its checks.
