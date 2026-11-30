---
name: debugging
version: 0.2.0
capability_id: WX-WORK-S176
metadata:
  work:
    stableId: S176
    evalSuiteId: S176
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S176-debugging.md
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
          const: offline-functional-qa
        observations:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              area:
                type: string
                enum:
                  - display
                  - ordering
                  - data-shape
              baseline:
                type: string
                enum:
                  - matches-expectation
                  - differs-from-expectation
                  - unknown
              candidate:
                type: string
                enum:
                  - matches-expectation
                  - differs-from-expectation
                  - unknown
              baselineEvidence:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              candidateEvidence:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
            required:
              - checkId
              - area
              - baseline
              - candidate
              - baselineEvidence
              - candidateEvidence
            additionalProperties: false
          minItems: 1
          maxItems: 30
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            caseSetId:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            baseline:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            candidate:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - caseSetId
            - baseline
            - candidate
          additionalProperties: false
      required:
        - syntheticOnly
        - scope
        - observations
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-functional-triage-draft
        observations:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
                pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
              area:
                type: string
                enum:
                  - display
                  - ordering
                  - data-shape
              baseline:
                type: string
                enum:
                  - matches-expectation
                  - differs-from-expectation
                  - unknown
              candidate:
                type: string
                enum:
                  - matches-expectation
                  - differs-from-expectation
                  - unknown
              baselineEvidence:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              candidateEvidence:
                anyOf:
                  - type: string
                    pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
                  - type: "null"
              disposition:
                type: string
                enum:
                  - candidate-only-difference
                  - both-differ
                  - baseline-only-difference
                  - both-match
                  - evidence-missing
              gaps:
                type: array
                items:
                  type: string
                  enum:
                    - baseline
                    - candidate
                maxItems: 2
            required:
              - checkId
              - area
              - baseline
              - candidate
              - baselineEvidence
              - candidateEvidence
              - disposition
              - gaps
            additionalProperties: false
          minItems: 1
          maxItems: 30
        validation:
          type: string
          enum:
            - observations-ready-for-review
            - needs-evidence
        cause:
          type: string
          const: not-determined
        requiresHumanReview:
          type: boolean
          const: true
        sources:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            caseSetId:
              type: string
              pattern: ^[a-zA-Z][a-zA-Z0-9._-]{0,79}$
            baseline:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
            candidate:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
              required:
                - versionId
                - sha256
                - artifactId
              additionalProperties: false
          required:
            - projectId
            - caseSetId
            - baseline
            - candidate
          additionalProperties: false
      required:
        - scope
        - observations
        - validation
        - cause
        - requiresHumanReview
        - sources
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S176 offline functional observation triage

The worker supplies exact authorized synthetic baseline and candidate observation files to scripts/triage.cjs.

Keep evidence references, compare only provided functional observations, and leave cause undetermined.
