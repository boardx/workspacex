---
name: risk-assessment
version: 2.0.0
capability_id: WX-WORK-S010
metadata:
  work:
    stableId: S010
    evalSuiteId: S010
    domain: Shared
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S010-risk-assessment.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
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
        projectId:
          type: string
          minLength: 1
          maxLength: 80
        budgetReceipt:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            expectedSha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - expectedSha256
          additionalProperties: false
        budgetSource:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            artifactId:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - versionId
            - sha256
            - artifactId
          additionalProperties: false
        riskSource:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            artifactId:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - versionId
            - sha256
            - artifactId
          additionalProperties: false
        optionIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          minItems: 2
          maxItems: 3
        observations:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
                minLength: 1
                maxLength: 80
              observationId:
                type: string
                minLength: 1
                maxLength: 80
              event:
                type: string
                minLength: 1
                maxLength: 240
            required:
              - optionId
              - observationId
              - event
            additionalProperties: false
          maxItems: 40
      required:
        - projectId
        - budgetReceipt
        - budgetSource
        - riskSource
        - optionIds
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        projectId:
          type: string
          minLength: 1
          maxLength: 80
        budgetReceipt:
          type: object
          properties:
            trialRunId:
              type: string
              minLength: 1
              maxLength: 80
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            expectedSha256:
              type: string
              pattern: ^[0-9a-f]{64}$
          required:
            - trialRunId
            - versionId
            - expectedSha256
          additionalProperties: false
        budgetSource:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            artifactId:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - versionId
            - sha256
            - artifactId
          additionalProperties: false
        riskSource:
          type: object
          properties:
            versionId:
              type: string
              minLength: 1
              maxLength: 80
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            artifactId:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - versionId
            - sha256
            - artifactId
          additionalProperties: false
        status:
          type: string
          const: pending-evidence-review
        blocker:
          type: string
          const: s171-reviewed-report-required
        options:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
                minLength: 1
                maxLength: 80
              riskStatus:
                type: string
                const: unknown
              evidenceStatus:
                type: string
                enum:
                  - unreviewed
                  - missing
              observations:
                type: array
                items:
                  type: object
                  properties:
                    optionId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    observationId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    event:
                      type: string
                      minLength: 1
                      maxLength: 240
                  required:
                    - optionId
                    - observationId
                    - event
                  additionalProperties: false
                maxItems: 40
            required:
              - optionId
              - riskStatus
              - evidenceStatus
              - observations
            additionalProperties: false
          minItems: 2
          maxItems: 3
      required:
        - projectId
        - budgetReceipt
        - budgetSource
        - riskSource
        - status
        - blocker
        - options
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# W009 synthetic risk evidence preparation

Call prepare(input) in scripts/prepare.cjs only with the worker-bound budget receipt and project evidence.

Keep risk unknown. Unreviewed observations cannot replace the required inline S171 report.
