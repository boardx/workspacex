---
name: data-pack-builder
version: 0.1.0
capability_id: WX-WORK-S102
metadata:
  work:
    stableId: S102
    evalSuiteId: S102
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S102-data-pack-builder.md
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
          const: build-data-pack-manifest
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 120
            packId:
              type: string
              minLength: 1
              maxLength: 120
          required:
            - projectId
            - packId
          additionalProperties: false
        requested:
          type: array
          items:
            type: object
            properties:
              artifactId:
                type: string
                minLength: 1
                maxLength: 120
              versionId:
                type: string
                minLength: 1
                maxLength: 120
              sizeBytes:
                type: integer
                minimum: 0
                maximum: 262144
              sha256:
                type: string
                pattern: ^[a-f0-9]{64}$
              required:
                type: boolean
            required:
              - artifactId
              - versionId
              - sizeBytes
              - sha256
              - required
            additionalProperties: false
          minItems: 1
          maxItems: 20
        supplied:
          type: array
          items:
            type: object
            properties:
              artifactId:
                type: string
                minLength: 1
                maxLength: 120
              versionId:
                type: string
                minLength: 1
                maxLength: 120
              contentBase64:
                type: string
                maxLength: 349528
                pattern: ^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$
            required:
              - artifactId
              - versionId
              - contentBase64
            additionalProperties: false
          maxItems: 20
        budgetBytes:
          type: integer
          exclusiveMinimum: 0
          maximum: 262144
      required:
        - syntheticOnly
        - intent
        - scope
        - requested
        - supplied
        - budgetBytes
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 120
            packId:
              type: string
              minLength: 1
              maxLength: 120
          required:
            - projectId
            - packId
          additionalProperties: false
        summary:
          type: string
          enum:
            - ready-for-review
            - blocked
        manifest:
          type: object
          properties:
            budgetBytes:
              type: integer
              exclusiveMinimum: 0
              maximum: 262144
            verifiedBytes:
              type: integer
              minimum: 0
              maximum: 5242880
            entries:
              type: array
              items:
                type: object
                properties:
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  sizeBytes:
                    type: integer
                    minimum: 0
                    maximum: 262144
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                required:
                  - artifactId
                  - versionId
                  - sizeBytes
                  - sha256
                additionalProperties: false
              maxItems: 20
          required:
            - budgetBytes
            - verifiedBytes
            - entries
          additionalProperties: false
        evidence:
          type: array
          items:
            type: object
            properties:
              ref:
                type: object
                properties:
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  sizeBytes:
                    type: integer
                    minimum: 0
                    maximum: 262144
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  required:
                    type: boolean
                required:
                  - artifactId
                  - versionId
                  - sizeBytes
                  - sha256
                  - required
                additionalProperties: false
              state:
                type: string
                enum:
                  - verified
                  - missing
                  - version-mismatch
                  - size-mismatch
                  - digest-mismatch
                  - ambiguous
              observedSizeBytes:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 262146
                  - type: "null"
            required:
              - ref
              - state
              - observedSizeBytes
            additionalProperties: false
          minItems: 1
          maxItems: 20
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: supplied-synthetic-bytes-only
        unknowns:
          type: array
          items:
            type: object
            properties:
              ref:
                type: object
                properties:
                  artifactId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  sizeBytes:
                    type: integer
                    minimum: 0
                    maximum: 262144
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  required:
                    type: boolean
                required:
                  - artifactId
                  - versionId
                  - sizeBytes
                  - sha256
                  - required
                additionalProperties: false
              state:
                type: string
                enum:
                  - verified
                  - missing
                  - version-mismatch
                  - size-mismatch
                  - digest-mismatch
                  - ambiguous
              observedSizeBytes:
                anyOf:
                  - type: integer
                    minimum: 0
                    maximum: 262146
                  - type: "null"
            required:
              - ref
              - state
              - observedSizeBytes
            additionalProperties: false
          maxItems: 20
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - resolve-required-source
              - resolve-optional-source
              - reduce-pack-size
          maxItems: 3
        validation:
          type: object
          properties:
            requiredVerified:
              type: boolean
            withinBudget:
              type: boolean
          required:
            - requiredVerified
            - withinBudget
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - unverified-required-source
              - unverified-optional-source
              - over-budget
          maxItems: 3
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - manifest
        - evidence
        - assumptions
        - unknowns
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S102 synthetic data pack manifest

Call buildManifest(input) in scripts/manifest.cjs with explicit exact references and bounded synthetic bytes.

Check every requested version, byte length and SHA-256. Missing optional evidence stays unknown; unresolved required evidence or an exceeded budget blocks the manifest.

Return only a pending human review manifest and evidence findings. Do not emit source bytes, publish or send a pack.
