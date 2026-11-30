---
name: statistical-analysis
version: 1.0.1
capability_id: WX-WORK-S161
metadata:
  work:
    stableId: S161
    evalSuiteId: S161
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S161-statistical-analysis.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: data/skills/statistical-analysis/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: K-Dense-AI/claude-scientific-skills
        path: skills/statistical-analysis/SKILL.md
        commit: 49c6e97775eaa18ba791bebe23162a70ae601c18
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
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        design:
          type: object
          properties:
            evidence:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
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
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - projectId
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
            randomizationUnit:
              type: string
              enum:
                - participant
                - account
                - device
            arms:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: object
                  properties:
                    armId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    weightBasisPoints:
                      type: integer
                      minimum: 1
                      maximum: 9999
                  required:
                    - armId
                    - weightBasisPoints
                  additionalProperties: false
                - type: object
                  properties:
                    armId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    weightBasisPoints:
                      type: integer
                      minimum: 1
                      maximum: 9999
                  required:
                    - armId
                    - weightBasisPoints
                  additionalProperties: false
          required:
            - evidence
            - randomizationUnit
            - arms
          additionalProperties: false
        observation:
          type: object
          properties:
            evidence:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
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
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - projectId
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
            countingUnit:
              type: string
              enum:
                - participant
                - account
                - device
            arms:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: object
                  properties:
                    armId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    units:
                      type: integer
                      minimum: 0
                      maximum: 100000000
                  required:
                    - armId
                    - units
                  additionalProperties: false
                - type: object
                  properties:
                    armId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    units:
                      type: integer
                      minimum: 0
                      maximum: 100000000
                  required:
                    - armId
                    - units
                  additionalProperties: false
          required:
            - evidence
            - countingUnit
            - arms
          additionalProperties: false
      required:
        - syntheticOnly
        - projectId
        - design
        - observation
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: experiment-srm-preflight
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        designRef:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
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
            anchor:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - projectId
            - sourceId
            - versionId
            - sha256
            - anchor
          additionalProperties: false
        observationRef:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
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
            anchor:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - projectId
            - sourceId
            - versionId
            - sha256
            - anchor
          additionalProperties: false
        inputSnapshotSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        codeSha256:
          type: string
          pattern: ^[a-f0-9]{64}$
        srm:
          anyOf:
            - type: object
              properties:
                status:
                  type: string
                  const: evaluated
                threshold:
                  type: number
                  const: 0.001
                method:
                  type: string
                  const: pearson-chi-square-df1
                chiSquare:
                  type: number
                  minimum: 0
                pValue:
                  type: number
                  minimum: 0
                  maximum: 1
                detected:
                  type: boolean
                arms:
                  type: array
                  minItems: 2
                  maxItems: 2
                  items:
                    - type: object
                      properties:
                        armId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        units:
                          type: integer
                          minimum: 0
                          maximum: 100000000
                        expectedUnits:
                          type: number
                          minimum: 5
                      required:
                        - armId
                        - units
                        - expectedUnits
                      additionalProperties: false
                    - type: object
                      properties:
                        armId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        units:
                          type: integer
                          minimum: 0
                          maximum: 100000000
                        expectedUnits:
                          type: number
                          minimum: 5
                      required:
                        - armId
                        - units
                        - expectedUnits
                      additionalProperties: false
              required:
                - status
                - threshold
                - method
                - chiSquare
                - pValue
                - detected
                - arms
              additionalProperties: false
            - type: object
              properties:
                status:
                  type: string
                  const: not-run
                reason:
                  type: string
                  enum:
                    - empty-sample
                    - expected-count-too-small
                    - unit-mismatch
              required:
                - status
                - reason
              additionalProperties: false
        verdict:
          type: string
          enum:
            - invalid-design
            - inconclusive
            - allocation-screen-passed
        effectsAnalyzed:
          type: boolean
          const: false
        sourcesVerified:
          type: boolean
          const: false
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - mode
        - projectId
        - designRef
        - observationRef
        - inputSnapshotSha256
        - codeSha256
        - srm
        - verdict
        - effectsAnalyzed
        - sourcesVerified
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S161 synthetic experiment allocation preflight

Call screenAllocation(input) in scripts/screen.cjs after validating the bounded synthetic allocation fixture.

Report only allocation counts, the two-arm sample-ratio mismatch check and applicability. Keep outcome analysis disabled.

This is not full S161. A cleared allocation check does not validate design, authorize S158 bypass, or establish an effect.
