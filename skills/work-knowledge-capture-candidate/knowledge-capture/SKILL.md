---
name: knowledge-capture
version: 1.0.1
capability_id: WX-WORK-S016
metadata:
  work:
    stableId: S016
    evalSuiteId: S016
    domain: Shared
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S016-knowledge-capture.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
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
        captureContext:
          type: string
          const: sweep
        domainProfile:
          type: string
          const: general
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        generatedAt:
          type: string
          format: date-time
        maxRecords:
          type: integer
          minimum: 1
          maximum: 50
        source:
          type: object
          properties:
            sourceId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            sourceVersionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            sourceKind:
              type: string
              enum:
                - chat-thread
                - meeting-record
                - document
                - project-evidence
            observedAt:
              type: string
              format: date-time
            sourceLayer:
              type: string
              enum:
                - personal
                - project
            content:
              type: string
              minLength: 1
              maxLength: 12000
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - sourceId
            - sourceVersionId
            - sourceKind
            - observedAt
            - sourceLayer
            - content
            - sha256
          additionalProperties: false
      required:
        - syntheticOnly
        - captureContext
        - domainProfile
        - locale
        - generatedAt
        - maxRecords
        - source
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            proposalId:
              type: string
              minLength: 64
              maxLength: 64
            captureContext:
              type: string
              const: sweep
            maxLayer:
              type: string
              enum:
                - personal
                - project
            records:
              type: array
              items:
                anyOf:
                  - type: object
                    properties:
                      recordId:
                        type: string
                        minLength: 64
                        maxLength: 64
                      sourceId:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,160}$
                      sourceVersionId:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,160}$
                      observedAt:
                        type: string
                        format: date-time
                      entityRefs:
                        type: array
                        minItems: 0
                        maxItems: 0
                        items: []
                      statement:
                        type: string
                        minLength: 1
                        maxLength: 280
                      evidence:
                        type: array
                        items:
                          type: object
                          properties:
                            quote:
                              type: string
                              minLength: 1
                              maxLength: 280
                            anchor:
                              type: string
                              pattern: ^L[1-9][0-9]*$
                            stance:
                              type: string
                              const: supporting
                          required:
                            - quote
                            - anchor
                            - stance
                          additionalProperties: false
                        minItems: 1
                        maxItems: 1
                      validFrom:
                        type: string
                        format: date-time
                      reviewTriggers:
                        type: array
                        minItems: 0
                        maxItems: 0
                        items: []
                      proposedLayer:
                        type: string
                        enum:
                          - personal
                          - project
                      intent:
                        type: string
                        const: new
                      captureKind:
                        type: string
                        enum:
                          - open-question
                          - commitment-pointer
                    required:
                      - recordId
                      - sourceId
                      - sourceVersionId
                      - observedAt
                      - entityRefs
                      - statement
                      - evidence
                      - validFrom
                      - reviewTriggers
                      - proposedLayer
                      - intent
                      - captureKind
                    additionalProperties: false
                  - type: object
                    properties:
                      recordId:
                        type: string
                        minLength: 64
                        maxLength: 64
                      sourceId:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,160}$
                      sourceVersionId:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,160}$
                      observedAt:
                        type: string
                        format: date-time
                      entityRefs:
                        type: array
                        minItems: 0
                        maxItems: 0
                        items: []
                      statement:
                        type: string
                        minLength: 1
                        maxLength: 280
                      evidence:
                        type: array
                        items:
                          type: object
                          properties:
                            quote:
                              type: string
                              minLength: 1
                              maxLength: 280
                            anchor:
                              type: string
                              pattern: ^L[1-9][0-9]*$
                            stance:
                              type: string
                              const: supporting
                          required:
                            - quote
                            - anchor
                            - stance
                          additionalProperties: false
                        minItems: 1
                        maxItems: 1
                      validFrom:
                        type: string
                        format: date-time
                      reviewTriggers:
                        type: array
                        minItems: 0
                        maxItems: 0
                        items: []
                      proposedLayer:
                        type: string
                        enum:
                          - personal
                          - project
                      intent:
                        type: string
                        const: new
                      captureKind:
                        type: string
                        enum:
                          - decision
                          - fact
                          - definition
                          - procedure
                      writePath:
                        type: string
                        const: proposed-unwired
                    required:
                      - recordId
                      - sourceId
                      - sourceVersionId
                      - observedAt
                      - entityRefs
                      - statement
                      - evidence
                      - validFrom
                      - reviewTriggers
                      - proposedLayer
                      - intent
                      - captureKind
                      - writePath
                    additionalProperties: false
              maxItems: 50
            dropped:
              type: array
              items:
                type: object
                properties:
                  unitRef:
                    type: string
                  reason:
                    type: string
                    enum:
                      - no-verbatim-support
                      - not-durable
                      - opinion-only
                required:
                  - unitRef
                  - reason
                additionalProperties: false
            gaps:
              type: array
              items:
                type: object
                properties:
                  question:
                    type: string
                    maxLength: 280
                  askedIn:
                    type: object
                    properties:
                      sourceId:
                        type: string
                        pattern: ^[A-Za-z0-9_-]{1,160}$
                      anchor:
                        type: string
                    required:
                      - sourceId
                      - anchor
                    additionalProperties: false
                  reason:
                    type: string
                    const: no-authoritative-answer
                required:
                  - question
                  - askedIn
                  - reason
                additionalProperties: false
            blockers:
              type: array
              items:
                type: object
                properties:
                  recordId:
                    type: string
                    minLength: 64
                    maxLength: 64
                  code:
                    type: string
                    const: CAPTURE_WRITE_PATH_UNWIRED
                  detail:
                    type: string
                required:
                  - recordId
                  - code
                  - detail
                additionalProperties: false
            generatedAt:
              type: string
              format: date-time
          required:
            - ok
            - proposalId
            - captureContext
            - maxLayer
            - records
            - dropped
            - gaps
            - blockers
            - generatedAt
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: object
              properties:
                code:
                  type: string
                  enum:
                    - CAPTURE_INPUT_INVALID
                    - CAPTURE_SOURCE_VERSION_GONE
                detail:
                  type: string
              required:
                - code
                - detail
              additionalProperties: false
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S016 labelled knowledge capture candidate

Call capture(input) in scripts/capture.cjs for one synthetic general sweep source with explicit line labels.

Preserve exact line anchors and source version. Recognize explicit labels only. Capture commitments and open questions without a write path.

Refuse digest mismatches. This candidate does not read authorized source bytes, write to knowledge, or create tasks.
