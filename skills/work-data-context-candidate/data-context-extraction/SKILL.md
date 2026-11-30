---
name: data-context-extraction
version: 0.1.0
capability_id: WX-WORK-S165
metadata:
  work:
    stableId: S165
    evalSuiteId: S165
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S165-data-context-extraction.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: data/skills/explore-data/SKILL.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: wshobson/agents
        path: plugins/data-engineering/skills/data-quality-frameworks/SKILL.md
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
        intent:
          type: string
          minLength: 1
          maxLength: 300
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            datasetId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - projectId
            - datasetId
          additionalProperties: false
        requestedFields:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          minItems: 1
          maxItems: 20
        sources:
          type: array
          items:
            type: object
            properties:
              scope:
                type: object
                properties:
                  projectId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  datasetId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - projectId
                  - datasetId
                additionalProperties: false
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
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
              rowGrain:
                anyOf:
                  - type: string
                    enum:
                      - event
                      - entity
                      - daily-total
                      - weekly-total
                  - type: "null"
              timeBasis:
                anyOf:
                  - type: string
                    enum:
                      - event-time-utc
                      - load-time-utc
                      - period-end-utc
                  - type: "null"
              fields:
                type: array
                items:
                  type: object
                  properties:
                    key:
                      type: string
                      minLength: 1
                      maxLength: 100
                    kind:
                      type: string
                      enum:
                        - identifier
                        - integer
                        - decimal
                        - timestamp
                        - category
                    unit:
                      anyOf:
                        - type: string
                          minLength: 1
                          maxLength: 100
                        - type: "null"
                    nullable:
                      type:
                        - boolean
                        - "null"
                  required:
                    - key
                    - kind
                    - unit
                    - nullable
                  additionalProperties: false
                maxItems: 80
            required:
              - scope
              - evidence
              - rowGrain
              - timeBasis
              - fields
            additionalProperties: false
          minItems: 1
          maxItems: 12
      required:
        - syntheticOnly
        - intent
        - scope
        - requestedFields
        - sources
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
              maxLength: 100
            datasetId:
              type: string
              minLength: 1
              maxLength: 100
          required:
            - projectId
            - datasetId
          additionalProperties: false
        summary:
          type: string
          minLength: 1
          maxLength: 300
        status:
          type: string
          enum:
            - needs-evidence
            - conflicting-evidence
            - pending-review
        sourceRefs:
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
            required:
              - sourceId
              - versionId
              - sha256
              - anchor
            additionalProperties: false
          minItems: 1
          maxItems: 12
        artifact:
          type: object
          properties:
            rowGrain:
              anyOf:
                - type: object
                  properties:
                    status:
                      type: string
                      const: unknown
                    alternatives:
                      type: array
                      minItems: 0
                      maxItems: 0
                      items: []
                  required:
                    - status
                    - alternatives
                  additionalProperties: false
                - type: object
                  properties:
                    status:
                      type: string
                      const: declared
                    alternatives:
                      type: array
                      minItems: 1
                      maxItems: 1
                      items:
                        - type: object
                          properties:
                            value:
                              type: string
                              enum:
                                - event
                                - entity
                                - daily-total
                                - weekly-total
                            evidence:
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
                                required:
                                  - sourceId
                                  - versionId
                                  - sha256
                                  - anchor
                                additionalProperties: false
                              minItems: 1
                              maxItems: 12
                          required:
                            - value
                            - evidence
                          additionalProperties: false
                  required:
                    - status
                    - alternatives
                  additionalProperties: false
                - type: object
                  properties:
                    status:
                      type: string
                      const: conflicting
                    alternatives:
                      type: array
                      items:
                        type: object
                        properties:
                          value:
                            type: string
                            enum:
                              - event
                              - entity
                              - daily-total
                              - weekly-total
                          evidence:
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
                              required:
                                - sourceId
                                - versionId
                                - sha256
                                - anchor
                              additionalProperties: false
                            minItems: 1
                            maxItems: 12
                        required:
                          - value
                          - evidence
                        additionalProperties: false
                      minItems: 2
                      maxItems: 12
                  required:
                    - status
                    - alternatives
                  additionalProperties: false
            timeBasis:
              anyOf:
                - type: object
                  properties:
                    status:
                      type: string
                      const: unknown
                    alternatives:
                      type: array
                      minItems: 0
                      maxItems: 0
                      items: []
                  required:
                    - status
                    - alternatives
                  additionalProperties: false
                - type: object
                  properties:
                    status:
                      type: string
                      const: declared
                    alternatives:
                      type: array
                      minItems: 1
                      maxItems: 1
                      items:
                        - type: object
                          properties:
                            value:
                              type: string
                              enum:
                                - event-time-utc
                                - load-time-utc
                                - period-end-utc
                            evidence:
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
                                required:
                                  - sourceId
                                  - versionId
                                  - sha256
                                  - anchor
                                additionalProperties: false
                              minItems: 1
                              maxItems: 12
                          required:
                            - value
                            - evidence
                          additionalProperties: false
                  required:
                    - status
                    - alternatives
                  additionalProperties: false
                - type: object
                  properties:
                    status:
                      type: string
                      const: conflicting
                    alternatives:
                      type: array
                      items:
                        type: object
                        properties:
                          value:
                            type: string
                            enum:
                              - event-time-utc
                              - load-time-utc
                              - period-end-utc
                          evidence:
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
                              required:
                                - sourceId
                                - versionId
                                - sha256
                                - anchor
                              additionalProperties: false
                            minItems: 1
                            maxItems: 12
                        required:
                          - value
                          - evidence
                        additionalProperties: false
                      minItems: 2
                      maxItems: 12
                  required:
                    - status
                    - alternatives
                  additionalProperties: false
            fields:
              type: array
              items:
                type: object
                properties:
                  key:
                    type: string
                    minLength: 1
                    maxLength: 100
                  definition:
                    anyOf:
                      - type: object
                        properties:
                          status:
                            type: string
                            const: unknown
                          alternatives:
                            type: array
                            minItems: 0
                            maxItems: 0
                            items: []
                        required:
                          - status
                          - alternatives
                        additionalProperties: false
                      - type: object
                        properties:
                          status:
                            type: string
                            const: declared
                          alternatives:
                            type: array
                            minItems: 1
                            maxItems: 1
                            items:
                              - type: object
                                properties:
                                  value:
                                    type: object
                                    properties:
                                      kind:
                                        type: string
                                        enum:
                                          - identifier
                                          - integer
                                          - decimal
                                          - timestamp
                                          - category
                                      unit:
                                        anyOf:
                                          - type: string
                                            minLength: 1
                                            maxLength: 100
                                          - type: "null"
                                      nullable:
                                        type:
                                          - boolean
                                          - "null"
                                    required:
                                      - kind
                                      - unit
                                      - nullable
                                    additionalProperties: false
                                  evidence:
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
                                      required:
                                        - sourceId
                                        - versionId
                                        - sha256
                                        - anchor
                                      additionalProperties: false
                                    minItems: 1
                                    maxItems: 12
                                required:
                                  - value
                                  - evidence
                                additionalProperties: false
                        required:
                          - status
                          - alternatives
                        additionalProperties: false
                      - type: object
                        properties:
                          status:
                            type: string
                            const: conflicting
                          alternatives:
                            type: array
                            items:
                              type: object
                              properties:
                                value:
                                  type: object
                                  properties:
                                    kind:
                                      type: string
                                      enum:
                                        - identifier
                                        - integer
                                        - decimal
                                        - timestamp
                                        - category
                                    unit:
                                      anyOf:
                                        - type: string
                                          minLength: 1
                                          maxLength: 100
                                        - type: "null"
                                    nullable:
                                      type:
                                        - boolean
                                        - "null"
                                  required:
                                    - kind
                                    - unit
                                    - nullable
                                  additionalProperties: false
                                evidence:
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
                                    required:
                                      - sourceId
                                      - versionId
                                      - sha256
                                      - anchor
                                    additionalProperties: false
                                  minItems: 1
                                  maxItems: 12
                              required:
                                - value
                                - evidence
                              additionalProperties: false
                            minItems: 2
                            maxItems: 12
                        required:
                          - status
                          - alternatives
                        additionalProperties: false
                required:
                  - key
                  - definition
                additionalProperties: false
              minItems: 1
              maxItems: 20
          required:
            - rowGrain
            - timeBasis
            - fields
          additionalProperties: false
        validation:
          type: string
          const: declared-metadata-compared
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-metadata-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: source-authority-unverified
        recommendedAction:
          type: string
          enum:
            - add-missing-metadata
            - resolve-source-conflict
            - review-context
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - status
        - sourceRefs
        - artifact
        - validation
        - assumptions
        - riskFlags
        - recommendedAction
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S165 Data Context Extraction

Use the bounded synthetic fixture and call extractDataContext(input) in scripts/extract.cjs.

Keep evidence references on each declared alternative. Surface missing or conflicting metadata and require human review.

This candidate does not read data rows, grant access, or activate monitoring.
