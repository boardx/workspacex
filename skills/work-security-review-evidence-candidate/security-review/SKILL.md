---
name: security-review
version: 0.1.0
capability_id: WX-WORK-S180
metadata:
  work:
    stableId: S180
    evalSuiteId: S180
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S180-security-review.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: wshobson/agents
        path: plugins/review-agent-governance/README.md
        commit: c96b5f6552dba32e4492307493ee613581430715
        license: MIT
        strategy: reference-only
        copied: false
      - repo: anthropics/skills
        path: skills/skill-creator/SKILL.md
        commit: e4bb5d960d87126ff3b3a8af1a104b7db67560ba
        license: Apache-2.0
        strategy: reference-only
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
          const: review-attestation-readiness
        subject:
          type: object
          properties:
            scopeId:
              type: string
              pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])
            revisionSha256:
              type: string
              pattern: ^[a-f0-9]{64}$(?![\s\S])
          required:
            - scopeId
            - revisionSha256
          additionalProperties: false
        asOf:
          type: string
          minLength: 10
          maxLength: 10
          format: date
        attestations:
          type: array
          items:
            type: object
            properties:
              scopeId:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])
              revisionSha256:
                type: string
                pattern: ^[a-f0-9]{64}$(?![\s\S])
              control:
                type: string
                enum:
                  - access-governance
                  - change-authorization
                  - audit-evidence
              evidenceRef:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])
              evidenceSha256:
                type: string
                pattern: ^[a-f0-9]{64}$(?![\s\S])
              observedOn:
                type: string
                minLength: 10
                maxLength: 10
                format: date
              validThrough:
                type: string
                minLength: 10
                maxLength: 10
                format: date
              disposition:
                type: string
                enum:
                  - recorded
                  - gap
                  - not-assessed
            required:
              - scopeId
              - revisionSha256
              - control
              - evidenceRef
              - evidenceSha256
              - observedOn
              - validThrough
              - disposition
            additionalProperties: false
          maxItems: 24
      required:
        - syntheticOnly
        - intent
        - subject
        - asOf
        - attestations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-defensive-attestation-checklist
        subject:
          type: object
          properties:
            scopeId:
              type: string
              pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])
            revisionSha256:
              type: string
              pattern: ^[a-f0-9]{64}$(?![\s\S])
          required:
            - scopeId
            - revisionSha256
          additionalProperties: false
        asOf:
          type: string
          minLength: 10
          maxLength: 10
          format: date
        checks:
          type: array
          items:
            type: object
            properties:
              control:
                type: string
                enum:
                  - access-governance
                  - change-authorization
                  - audit-evidence
              state:
                type: string
                enum:
                  - evidence-ready
                  - missing-evidence
                  - scope-mismatch
                  - revision-mismatch
                  - outside-validity
                  - multiple-current-attestations
                  - reported-gap
                  - not-assessed
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    evidenceRef:
                      type: string
                      pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])
                    evidenceSha256:
                      type: string
                      pattern: ^[a-f0-9]{64}$(?![\s\S])
                  required:
                    - evidenceRef
                    - evidenceSha256
                  additionalProperties: false
                maxItems: 24
            required:
              - control
              - state
              - evidence
            additionalProperties: false
          minItems: 3
          maxItems: 3
        reviewState:
          type: string
          enum:
            - evidence-ready-for-human-review
            - needs-resolution
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - subject
        - asOf
        - checks
        - reviewState
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S180 security review evidence checklist

Run review(input) from scripts/review.cjs with synthetic attestations for one declared scope and revision.

Compare each required category with evidence from the same scope and revision whose validity includes the review date.

Separate missing, stale, conflicting, and unassessed evidence. Report evidence readiness for a human reviewer.

This offline draft reads only the supplied attestation fields. A recorded attestation does not establish that the control is effective.
