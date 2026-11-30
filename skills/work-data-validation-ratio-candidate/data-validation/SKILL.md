---
name: data-validation
version: 4.0.0
capability_id: WX-WORK-S158
metadata:
  work:
    stableId: S158
    evalSuiteId: S158
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S158-data-validation.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: data/skills/validate-data/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: unionai-oss/pandera
        path: pandera/errors.py
        commit: 6e23433b4f010fdadc2e11b6229a43afd792abed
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
        datasetRef:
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
          required:
            - projectId
            - sourceId
            - versionId
            - sha256
          additionalProperties: false
        metricContract:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            metricId:
              type: string
              minLength: 1
              maxLength: 100
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            contractSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            denominator:
              type: string
              const: eligible-observations
            numerator:
              type: string
              const: converted-eligible-observations
            unit:
              type: string
              const: parts-per-million
          required:
            - projectId
            - metricId
            - versionId
            - contractSha256
            - denominator
            - numerator
            - unit
          additionalProperties: false
        evaluationWindow:
          type: object
          properties:
            startInclusive:
              type: string
              format: date-time
            endExclusive:
              type: string
              format: date-time
          required:
            - startInclusive
            - endExclusive
          additionalProperties: false
        claim:
          type: object
          properties:
            metricContract:
              type: object
              properties:
                projectId:
                  type: string
                  minLength: 1
                  maxLength: 100
                metricId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                contractSha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                denominator:
                  type: string
                  const: eligible-observations
                numerator:
                  type: string
                  const: converted-eligible-observations
                unit:
                  type: string
                  const: parts-per-million
              required:
                - projectId
                - metricId
                - versionId
                - contractSha256
                - denominator
                - numerator
                - unit
              additionalProperties: false
            window:
              type: object
              properties:
                startInclusive:
                  type: string
                  format: date-time
                endExclusive:
                  type: string
                  format: date-time
              required:
                - startInclusive
                - endExclusive
              additionalProperties: false
            figures:
              type: object
              properties:
                numerator:
                  type: integer
                  minimum: 0
                  maximum: 10000
                denominator:
                  type: integer
                  minimum: 0
                  maximum: 10000
                ratioPpm:
                  anyOf:
                    - type: integer
                      minimum: 0
                      maximum: 1000000
                    - type: "null"
              required:
                - numerator
                - denominator
                - ratioPpm
              additionalProperties: false
          required:
            - metricContract
            - window
            - figures
          additionalProperties: false
        observations:
          type: array
          items:
            type: object
            properties:
              observationId:
                type: string
                minLength: 1
                maxLength: 100
              observedAt:
                type: string
                format: date-time
              eligible:
                type:
                  - boolean
                  - "null"
              converted:
                type:
                  - boolean
                  - "null"
            required:
              - observationId
              - observedAt
              - eligible
              - converted
            additionalProperties: false
          maxItems: 10000
      required:
        - syntheticOnly
        - projectId
        - datasetRef
        - metricContract
        - evaluationWindow
        - claim
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        status:
          type: string
          enum:
            - recomputed-match
            - blocked
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        datasetRef:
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
          required:
            - projectId
            - sourceId
            - versionId
            - sha256
          additionalProperties: false
        metricContract:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            metricId:
              type: string
              minLength: 1
              maxLength: 100
            versionId:
              type: string
              minLength: 1
              maxLength: 100
            contractSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            denominator:
              type: string
              const: eligible-observations
            numerator:
              type: string
              const: converted-eligible-observations
            unit:
              type: string
              const: parts-per-million
          required:
            - projectId
            - metricId
            - versionId
            - contractSha256
            - denominator
            - numerator
            - unit
          additionalProperties: false
        evaluationWindow:
          type: object
          properties:
            startInclusive:
              type: string
              format: date-time
            endExclusive:
              type: string
              format: date-time
          required:
            - startInclusive
            - endExclusive
          additionalProperties: false
        claimed:
          type: object
          properties:
            numerator:
              type: integer
              minimum: 0
              maximum: 10000
            denominator:
              type: integer
              minimum: 0
              maximum: 10000
            ratioPpm:
              anyOf:
                - type: integer
                  minimum: 0
                  maximum: 1000000
                - type: "null"
          required:
            - numerator
            - denominator
            - ratioPpm
          additionalProperties: false
        recomputed:
          anyOf:
            - type: object
              properties:
                numerator:
                  type: integer
                  minimum: 0
                  maximum: 10000
                denominator:
                  type: integer
                  minimum: 0
                  maximum: 10000
                ratioPpm:
                  anyOf:
                    - type: integer
                      minimum: 0
                      maximum: 1000000
                    - type: "null"
              required:
                - numerator
                - denominator
                - ratioPpm
              additionalProperties: false
            - type: "null"
        deltaPpm:
          anyOf:
            - type: integer
              minimum: -1000000
              maximum: 1000000
            - type: "null"
        includedObservations:
          type: integer
          minimum: 0
        excludedOutsideWindow:
          type: integer
          minimum: 0
        findings:
          type: array
          items:
            type: string
            enum:
              - no-observations-in-window
              - unknown-observation
              - ineligible-conversion
              - zero-denominator
              - claimed-count-mismatch
              - recompute-mismatch
          maxItems: 6
        sourceAuthorityVerified:
          type: boolean
          const: false
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - status
        - projectId
        - datasetRef
        - metricContract
        - evaluationWindow
        - claimed
        - recomputed
        - deltaPpm
        - includedObservations
        - excludedOutsideWindow
        - findings
        - sourceAuthorityVerified
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S158 synthetic ratio recomputation

Validate the bounded synthetic fixture, then call recomputeRatio(input) in scripts/recompute.cjs.

Independently recompute counts and ratio from raw observations. Compare the claimed figures while preserving the source and the exact metric and window.

Treat mismatches and unknowns as blocked. The candidate does not grant access, qualify the metric, or release any dashboard.
