---
name: knowledge-synthesis-review
version: 1.0.1
capability_id: WX-WORK-S169
metadata:
  work:
    stableId: S169
    evalSuiteId: S169
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S169-knowledge-synthesis.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: enterprise-search/skills/knowledge-synthesis/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: github/awesome-copilot
        path: skills/build-evidence-map/SKILL.md
        commit: 6c4d33b9cfca967a28bb2962ef4d55e4a384c88c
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
            topicId:
              type: string
              minLength: 1
              maxLength: 100
            questionIds:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 100
              minItems: 1
              maxItems: 20
          required:
            - projectId
            - topicId
            - questionIds
          additionalProperties: false
        items:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              projectId:
                type: string
                minLength: 1
                maxLength: 100
              topicId:
                type: string
                minLength: 1
                maxLength: 100
              questionId:
                type: string
                minLength: 1
                maxLength: 100
              slotId:
                type: string
                minLength: 1
                maxLength: 100
              contextId:
                type: string
                minLength: 1
                maxLength: 100
              statement:
                type: string
                minLength: 1
                maxLength: 500
              sourceText:
                type: string
                minLength: 1
                maxLength: 4000
              quote:
                type: string
                minLength: 1
                maxLength: 2000
              offset:
                type: integer
                minimum: 0
                maximum: 3999
              provenance:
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
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                  rootKey:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                  - rootKey
                additionalProperties: false
              revision:
                anyOf:
                  - type: object
                    properties:
                      decisionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      effectiveAt:
                        anyOf:
                          - type: string
                            format: date-time
                          - type: "null"
                    required:
                      - decisionId
                      - effectiveAt
                    additionalProperties: false
                  - type: "null"
            required:
              - itemId
              - projectId
              - topicId
              - questionId
              - slotId
              - contextId
              - statement
              - sourceText
              - quote
              - offset
              - provenance
              - revision
            additionalProperties: false
          minItems: 1
          maxItems: 60
      required:
        - syntheticOnly
        - scope
        - items
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-proposition-map
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            topicId:
              type: string
              minLength: 1
              maxLength: 100
            questionIds:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 100
              minItems: 1
              maxItems: 20
          required:
            - projectId
            - topicId
            - questionIds
          additionalProperties: false
        units:
          type: array
          items:
            type: object
            properties:
              unitId:
                type: string
                minLength: 1
                maxLength: 100
              questionId:
                type: string
                minLength: 1
                maxLength: 100
              slotId:
                type: string
                minLength: 1
                maxLength: 100
              contextId:
                type: string
                minLength: 1
                maxLength: 100
              statement:
                type: string
                minLength: 1
                maxLength: 500
              revision:
                anyOf:
                  - type: object
                    properties:
                      decisionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      effectiveAt:
                        anyOf:
                          - type: string
                            format: date-time
                          - type: "null"
                    required:
                      - decisionId
                      - effectiveAt
                    additionalProperties: false
                  - type: "null"
              knowledgeState:
                type: string
                enum:
                  - 待复核
                  - 被替代
              provenance:
                type: array
                items:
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
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 100
                    rootKey:
                      type: string
                      minLength: 1
                      maxLength: 100
                    itemId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    quote:
                      type: string
                      minLength: 1
                      maxLength: 2000
                  required:
                    - sourceId
                    - versionId
                    - sha256
                    - anchor
                    - rootKey
                    - itemId
                    - quote
                  additionalProperties: false
                minItems: 1
                maxItems: 60
            required:
              - unitId
              - questionId
              - slotId
              - contextId
              - statement
              - revision
              - knowledgeState
              - provenance
            additionalProperties: false
          maxItems: 60
        relations:
          type: array
          items:
            type: object
            properties:
              from:
                type: string
                minLength: 1
                maxLength: 100
              to:
                type: string
                minLength: 1
                maxLength: 100
              type:
                type: string
                enum:
                  - contradicts
                  - supersedes
              rationale:
                type: string
                enum:
                  - different-statements-in-same-context
                  - later-decision-version
            required:
              - from
              - to
              - type
              - rationale
            additionalProperties: false
          maxItems: 1770
        gaps:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    type: string
                    const: uncovered-rq
                  questionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - kind
                  - questionId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: single-cluster
                  unitId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - kind
                  - unitId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: ordering-unknown
                  questionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  slotId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  contextId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - kind
                  - questionId
                  - slotId
                  - contextId
                additionalProperties: false
          maxItems: 140
        outOfScope:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              reason:
                type: string
                const: outside-topic-or-question
            required:
              - itemId
              - reason
            additionalProperties: false
          maxItems: 60
        mergedDuplicates:
          type: integer
          minimum: 0
          maximum: 59
        sourceAuthorityVerified:
          type: boolean
          const: false
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - mode
        - scope
        - units
        - relations
        - gaps
        - outOfScope
        - mergedDuplicates
        - sourceAuthorityVerified
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S169 synthetic proposition mapping

Validate the bounded synthetic fixture and call buildSynthesisMap(input) in scripts/map.cjs.

Preserve verbatim provenance and separate disagreements from dated changes. Report missing evidence without endorsing claims.

This draft does not modify organizational knowledge or analyze clinical data.
