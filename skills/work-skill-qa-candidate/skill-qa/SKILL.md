---
name: skill-qa
version: 0.1.0
capability_id: WX-WORK-S183
metadata:
  work:
    stableId: S183
    evalSuiteId: S183
    domain: Engineering & IT
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S183-skill-qa.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/skills
        path: skills/skill-creator/SKILL.md
        commit: e4bb5d960d87126ff3b3a8af1a104b7db67560ba
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: wshobson/agents
        path: plugins/javascript-typescript/skills/javascript-testing-patterns/SKILL.md
        commit: c96b5f6552dba32e4492307493ee613581430715
        license: MIT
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
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-development-evidence
          required:
            - projectId
            - intent
          additionalProperties: false
        subject:
          type: object
          properties:
            stableId:
              type: string
              pattern: ^S\d{3}$
            version:
              type: string
              pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
            contentSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            suiteSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            fixturesSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            graderVersion:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - stableId
            - version
            - contentSha256
            - suiteSha256
            - fixturesSha256
            - graderVersion
          additionalProperties: false
        cases:
          type: array
          items:
            type: object
            properties:
              caseId:
                type: string
                minLength: 1
                maxLength: 100
              kind:
                type: string
                enum:
                  - normal-input
                  - invalid-input
                  - missing-input
                  - regression
              inputSha256:
                type: string
                pattern: ^[a-f0-9]{64}$
              expected:
                type: string
                enum:
                  - artifact-produced
                  - request-declined
                  - no-artifact
            required:
              - caseId
              - kind
              - inputSha256
              - expected
            additionalProperties: false
          minItems: 1
          maxItems: 60
        receipts:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  caseId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  subject:
                    type: object
                    properties:
                      stableId:
                        type: string
                        pattern: ^S\d{3}$
                      version:
                        type: string
                        pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
                      contentSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      suiteSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      fixturesSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      graderVersion:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - stableId
                      - version
                      - contentSha256
                      - suiteSha256
                      - fixturesSha256
                      - graderVersion
                    additionalProperties: false
                  inputSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  evidence:
                    type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - sourceId
                      - versionId
                      - sha256
                    additionalProperties: false
                  state:
                    type: string
                    const: completed
                  observed:
                    type: string
                    enum:
                      - artifact-produced
                      - request-declined
                      - no-artifact
                required:
                  - caseId
                  - subject
                  - inputSha256
                  - evidence
                  - state
                  - observed
                additionalProperties: false
              - type: object
                properties:
                  caseId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  subject:
                    type: object
                    properties:
                      stableId:
                        type: string
                        pattern: ^S\d{3}$
                      version:
                        type: string
                        pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
                      contentSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      suiteSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      fixturesSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      graderVersion:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - stableId
                      - version
                      - contentSha256
                      - suiteSha256
                      - fixturesSha256
                      - graderVersion
                    additionalProperties: false
                  inputSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  evidence:
                    type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - sourceId
                      - versionId
                      - sha256
                    additionalProperties: false
                  state:
                    type: string
                    const: skipped
                required:
                  - caseId
                  - subject
                  - inputSha256
                  - evidence
                  - state
                additionalProperties: false
              - type: object
                properties:
                  caseId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  subject:
                    type: object
                    properties:
                      stableId:
                        type: string
                        pattern: ^S\d{3}$
                      version:
                        type: string
                        pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
                      contentSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      suiteSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      fixturesSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      graderVersion:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - stableId
                      - version
                      - contentSha256
                      - suiteSha256
                      - fixturesSha256
                      - graderVersion
                    additionalProperties: false
                  inputSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  evidence:
                    type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - sourceId
                      - versionId
                      - sha256
                    additionalProperties: false
                  state:
                    type: string
                    const: runner-error
                required:
                  - caseId
                  - subject
                  - inputSha256
                  - evidence
                  - state
                additionalProperties: false
          maxItems: 60
      required:
        - syntheticOnly
        - scope
        - subject
        - cases
        - receipts
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 160
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: review-development-evidence
          required:
            - projectId
            - intent
          additionalProperties: false
        subject:
          type: object
          properties:
            stableId:
              type: string
              pattern: ^S\d{3}$
            version:
              type: string
              pattern: ^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$
            contentSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            suiteSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            fixturesSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            graderVersion:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - stableId
            - version
            - contentSha256
            - suiteSha256
            - fixturesSha256
            - graderVersion
          additionalProperties: false
        status:
          type: string
          enum:
            - review-ready
            - blocked
        caseResults:
          type: array
          items:
            type: object
            properties:
              caseId:
                type: string
                minLength: 1
                maxLength: 100
              expected:
                type: string
                enum:
                  - artifact-produced
                  - request-declined
                  - no-artifact
              observed:
                anyOf:
                  - type: string
                    enum:
                      - artifact-produced
                      - request-declined
                      - no-artifact
                  - type: "null"
              status:
                type: string
                enum:
                  - matched
                  - unexpected-outcome
                  - missing-receipt
                  - mismatched-evidence
                  - skipped
                  - runner-error
              evidence:
                anyOf:
                  - type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                    required:
                      - sourceId
                      - versionId
                      - sha256
                    additionalProperties: false
                  - type: "null"
            required:
              - caseId
              - expected
              - observed
              - status
              - evidence
            additionalProperties: false
          minItems: 1
          maxItems: 60
        unexpectedCaseIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          maxItems: 60
        missingCoverage:
          type: array
          items:
            type: string
            enum:
              - normal-input
              - invalid-input
              - missing-input
          maxItems: 3
        recommendation:
          type: string
          enum:
            - submit-development-evidence-for-review
            - resolve-evidence-gaps
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-receipts-only
        validation:
          type: string
          const: compared-declared-evidence
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: receipt-authority-unverified
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - subject
        - status
        - caseResults
        - unexpectedCaseIds
        - missingCoverage
        - recommendation
        - assumptions
        - validation
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S183 development evidence matrix

Validate bounded synthetic test cases and receipts, then call reviewSkillQa(input) in scripts/review.cjs.

Compare only exact versioned evidence, report missing coverage and distinguish skips and runner errors.

The candidate never runs submitted code or changes qualification state. The output is for human review.
