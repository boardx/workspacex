---
name: deploy-checklist
version: 0.1.0
capability_id: WX-WORK-S178
metadata:
  work:
    stableId: S178
    evalSuiteId: S178
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S178-deploy-checklist.md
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
        releaseId:
          type: string
          pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
        releaseSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        materials:
          type: array
          items:
            type: object
            properties:
              item:
                type: string
                enum:
                  - artifact-provenance
                  - validation-summary
                  - observability-plan
                  - recovery-plan
                  - handoff-owner
              releaseSha256:
                type: string
                pattern: ^[a-f0-9]{64}$
              evidenceSha256:
                type: string
                pattern: ^[a-f0-9]{64}$
              state:
                type: string
                enum:
                  - documented
                  - open
                  - unknown
            required:
              - item
              - releaseSha256
              - evidenceSha256
              - state
            additionalProperties: false
          maxItems: 5
      required:
        - syntheticOnly
        - releaseId
        - releaseSha256
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: offline-synthetic-release-evidence
        releaseId:
          type: string
          pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
        releaseSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        checklist:
          type: array
          items:
            type: object
            properties:
              item:
                type: string
                enum:
                  - artifact-provenance
                  - validation-summary
                  - observability-plan
                  - recovery-plan
                  - handoff-owner
              status:
                type: string
                enum:
                  - documented
                  - open
                  - unknown
                  - stale-release
                  - missing
              evidence:
                anyOf:
                  - type: object
                    properties:
                      item:
                        type: string
                        enum:
                          - artifact-provenance
                          - validation-summary
                          - observability-plan
                          - recovery-plan
                          - handoff-owner
                      releaseSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      evidenceSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      state:
                        type: string
                        enum:
                          - documented
                          - open
                          - unknown
                    required:
                      - item
                      - releaseSha256
                      - evidenceSha256
                      - state
                    additionalProperties: false
                  - type: "null"
            required:
              - item
              - status
              - evidence
            additionalProperties: false
          minItems: 5
          maxItems: 5
        reviewState:
          type: string
          enum:
            - evidence-ready-for-review
            - needs-resolution
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - releaseId
        - releaseSha256
        - checklist
        - reviewState
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S178 offline release evidence checklist

Call checklist(input) in scripts/checklist.cjs with structured synthetic release evidence summaries.

Keep exact release references and distinguish documented, open, unknown, missing or stale evidence for human review.
