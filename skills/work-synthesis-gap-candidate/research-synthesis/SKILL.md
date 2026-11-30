---
name: research-synthesis
version: 1.0.1
capability_id: WX-WORK-S063
metadata:
  work:
    stableId: S063
    evalSuiteId: S063
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S063-research-synthesis.md
        commit: cc982b5d4edec83a0e8209a6eda9fd1a874eff5c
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
        upstream:
          type: object
          properties:
            trialRunId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        claimIds:
          type: array
          items:
            type: string
            pattern: ^[A-Za-z0-9_-]{1,160}$
          minItems: 1
          maxItems: 8
      required:
        - upstream
        - claimIds
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-reviewed-evidence-gaps
        upstream:
          type: object
          properties:
            trialRunId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - trialRunId
            - versionId
            - sha256
          additionalProperties: false
        findings:
          type: array
          items:
            not: {}
          maxItems: 0
        unansweredQuestions:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,160}$
              why:
                type: string
                const: insufficient
            required:
              - questionId
              - why
            additionalProperties: false
          minItems: 1
          maxItems: 8
      required:
        - scope
        - upstream
        - findings
        - unansweredQuestions
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S063 synthetic evidence-gap candidate

Given server-verified saved S171 trial evidence, execute gaps(request) from scripts/gaps.cjs.

The input contains only claim IDs with insufficient evidence and wording omit. Emit gaps without findings.

Do not treat this subset as qualified S063, independent appraisal or authorization.
