---
name: technical-documentation
version: 0.2.0
capability_id: WX-WORK-S179
metadata:
  work:
    stableId: S179
    evalSuiteId: S179
    domain: Engineering & IT
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S179-technical-documentation.md
        commit: f8ced9185840656a825185d21b778c2d77b95da9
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
        docType:
          type: string
          const: architecture
        audience:
          type: string
          const: author-team
        readerTask:
          type: string
          const: review-component-relationships
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        sources:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
                pattern: ^s[1-9][0-9]{0,3}$
              version:
                type: string
                pattern: ^\d{1,4}\.\d{1,4}\.\d{1,4}$
              sha256:
                type: string
                pattern: ^[a-f0-9]{64}$
            required:
              - sourceId
              - version
              - sha256
            additionalProperties: false
          maxItems: 20
        facts:
          type: array
          items:
            type: object
            properties:
              factId:
                type: string
                pattern: ^f[1-9][0-9]{0,3}$
              component:
                type: string
                pattern: ^[a-z][a-z0-9-]{0,23}$
              counterpart:
                type: string
                pattern: ^[a-z][a-z0-9-]{0,23}$
              relation:
                type: string
                enum:
                  - depends-on
                  - reads-from
                  - writes-to
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^s[1-9][0-9]{0,3}$
                  - type: "null"
            required:
              - factId
              - component
              - counterpart
              - relation
              - evidenceRef
            additionalProperties: false
          minItems: 1
          maxItems: 30
        metadata:
          type: object
          properties:
            owner:
              anyOf:
                - type: string
                  pattern: ^[a-z][a-z0-9-]{0,23}$
                - type: "null"
            appliesTo:
              anyOf:
                - type: string
                  pattern: ^\d{1,4}\.\d{1,4}\.\d{1,4}$
                - type: "null"
            reviewBy:
              anyOf:
                - type: string
                  enum:
                    - before-next-release
                    - on-contract-change
                - type: "null"
          required:
            - owner
            - appliesTo
            - reviewBy
          additionalProperties: false
        provenance:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            architecture:
              type: object
              properties:
                trialRunId:
                  type: string
                  minLength: 1
                  maxLength: 160
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
            graph:
              type: object
              properties:
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
          required:
            - projectId
            - architecture
            - graph
          additionalProperties: false
      required:
        - syntheticOnly
        - docType
        - audience
        - readerTask
        - locale
        - sources
        - facts
        - metadata
        - provenance
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-technical-documentation
        status:
          type: string
          const: draft
        docType:
          type: string
          const: architecture
        audience:
          type: string
          const: author-team
        readerTask:
          type: string
          const: review-component-relationships
        sections:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - high-level-design
                  - data-flow
              title:
                type: string
              content:
                type: string
              claims:
                type: array
                items:
                  type: object
                  properties:
                    factId:
                      type: string
                      pattern: ^f[1-9][0-9]{0,3}$
                    component:
                      type: string
                      pattern: ^[a-z][a-z0-9-]{0,23}$
                    counterpart:
                      type: string
                      pattern: ^[a-z][a-z0-9-]{0,23}$
                    relation:
                      type: string
                      enum:
                        - depends-on
                        - reads-from
                        - writes-to
                    evidenceRef:
                      anyOf:
                        - type: string
                          pattern: ^s[1-9][0-9]{0,3}$
                        - type: "null"
                    claimState:
                      type: string
                      enum:
                        - evidenced
                        - unverified
                  required:
                    - factId
                    - component
                    - counterpart
                    - relation
                    - evidenceRef
                    - claimState
                  additionalProperties: false
                maxItems: 30
            required:
              - kind
              - title
              - content
              - claims
            additionalProperties: false
          minItems: 2
          maxItems: 2
        metadata:
          type: object
          properties:
            owner:
              anyOf:
                - type: string
                  pattern: ^[a-z][a-z0-9-]{0,23}$
                - type: "null"
            appliesTo:
              anyOf:
                - type: string
                  pattern: ^\d{1,4}\.\d{1,4}\.\d{1,4}$
                - type: "null"
            reviewBy:
              anyOf:
                - type: string
                  enum:
                    - before-next-release
                    - on-contract-change
                - type: "null"
            lastVerifiedAt:
              type: "null"
            verifiedBy:
              type: "null"
          required:
            - owner
            - appliesTo
            - reviewBy
            - lastVerifiedAt
            - verifiedBy
          additionalProperties: false
        publishReadiness:
          type: string
          enum:
            - ready-for-review
            - needs-metadata
        sourceVersions:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
                pattern: ^s[1-9][0-9]{0,3}$
              version:
                type: string
                pattern: ^\d{1,4}\.\d{1,4}\.\d{1,4}$
              sha256:
                type: string
                pattern: ^[a-f0-9]{64}$
            required:
              - sourceId
              - version
              - sha256
            additionalProperties: false
          maxItems: 20
        unverifiedClaimCount:
          type: integer
          minimum: 0
          maximum: 30
        requiresHumanReview:
          type: boolean
          const: true
        provenance:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 160
            architecture:
              type: object
              properties:
                trialRunId:
                  type: string
                  minLength: 1
                  maxLength: 160
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - trialRunId
                - versionId
                - sha256
              additionalProperties: false
            graph:
              type: object
              properties:
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 160
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 160
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - artifactId
                - versionId
                - sha256
              additionalProperties: false
          required:
            - projectId
            - architecture
            - graph
          additionalProperties: false
      required:
        - scope
        - status
        - docType
        - audience
        - readerTask
        - sections
        - metadata
        - publishReadiness
        - sourceVersions
        - unverifiedClaimCount
        - requiresHumanReview
        - provenance
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S179 internal software architecture documentation draft

The worker supplies a current authorized S173 architecture draft to scripts/draft.cjs.

Retain exact source versions and mark each unsupported statement unverified. Leave all verification fields for human review.
