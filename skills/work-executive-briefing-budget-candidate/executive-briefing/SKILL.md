---
name: executive-briefing
version: 1.0.3
capability_id: WX-WORK-S020
metadata:
  work:
    stableId: S020
    evalSuiteId: S020
    domain: Shared
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S020-executive-briefing.md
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
        mode:
          type: string
          enum:
            - workflow-stage
            - direct-chat
        sourceReportRefs:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                const: s171-report
              ref:
                type: string
                minLength: 1
                maxLength: 96
            required:
              - kind
              - ref
            additionalProperties: false
          maxItems: 30
        items:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                const: audited-claim
              claimId:
                type: string
                minLength: 1
                maxLength: 96
              text:
                type: string
                minLength: 1
                maxLength: 400
              allowedAssertion:
                type: string
                enum:
                  - state
                  - likely
                  - preliminary
                  - hypothesis-only
                  - omit
              independentSupportCount:
                type: integer
                minimum: 0
              supportClusterIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 96
                maxItems: 30
              overclaimAllowed:
                type: string
                enum:
                  - state
                  - likely
                  - preliminary
                  - hypothesis-only
                  - omit
              partialSupportedVersion:
                type: string
                minLength: 1
                maxLength: 400
              sensitivity:
                type: string
                enum:
                  - normal
                  - internal-only
            required:
              - kind
              - claimId
              - text
              - allowedAssertion
              - independentSupportCount
              - supportClusterIds
              - sensitivity
            additionalProperties: false
          minItems: 1
          maxItems: 120
        requiredCaveats:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 400
          maxItems: 20
        question:
          type: string
          minLength: 1
          maxLength: 200
        audience:
          type: object
          properties:
            tier:
              type: string
              enum:
                - self
                - team
            locale:
              type: string
              enum:
                - zh-CN
                - en-US
          required:
            - tier
            - locale
          additionalProperties: false
        lengthBudget:
          type: object
          properties:
            bodyMax:
              type: integer
              exclusiveMinimum: 0
            bodyUnit:
              type: string
              enum:
                - cjk-chars
                - words
            blufMaxChars:
              type: integer
              minimum: 1
              maximum: 320
          required:
            - bodyMax
            - bodyUnit
            - blufMaxChars
          additionalProperties: false
        requireIndependentSupport:
          type: boolean
      required:
        - mode
        - sourceReportRefs
        - items
        - requiredCaveats
        - question
        - audience
        - lengthBudget
        - requireIndependentSupport
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            draftKind:
              type: string
              const: preliminary-draft
            bluf:
              type: "null"
            readerQuestion:
              type: string
              maxLength: 200
            provisionalLead:
              type: object
              properties:
                text:
                  type: string
                  maxLength: 320
                refId:
                  type: string
                  minLength: 1
                  maxLength: 96
                assertion:
                  type: string
                  const: preliminary
              required:
                - text
                - refId
                - assertion
              additionalProperties: false
            draftNotice:
              type: string
              minLength: 1
            keyPoints:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                    maxLength: 240
                  refId:
                    type: string
                    minLength: 1
                    maxLength: 96
                  refKind:
                    type: string
                    const: audited-claim
                  assertion:
                    type: string
                    const: preliminary
                  comparisonShown:
                    type: boolean
                    const: false
                  usedPartialVersion:
                    type: boolean
                required:
                  - text
                  - refId
                  - refKind
                  - assertion
                  - comparisonShown
                  - usedPartialVersion
                additionalProperties: false
              minItems: 1
              maxItems: 5
            caveats:
              type: array
              items:
                type: string
            notDecided:
              type: string
              minLength: 1
              maxLength: 200
            conflicts:
              type: array
              items:
                not: {}
              maxItems: 0
            unknowns:
              type: array
              items:
                not: {}
              maxItems: 0
            risks:
              type: array
              items:
                not: {}
              maxItems: 0
            omittedForAudience:
              type: array
              items:
                not: {}
              maxItems: 0
            distributionFlags:
              type: array
              items:
                not: {}
              maxItems: 0
            sentenceMap:
              type: array
              items:
                type: object
                properties:
                  sentenceIndex:
                    type: integer
                    minimum: 0
                  section:
                    type: string
                    enum:
                      - provisionalLead
                      - keyPoints
                  refIds:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 96
                    minItems: 1
                    maxItems: 1
                required:
                  - sentenceIndex
                  - section
                  - refIds
                additionalProperties: false
            stats:
              type: object
              properties:
                bodyLength:
                  type: integer
                  minimum: 0
                bodyUnit:
                  type: string
                  enum:
                    - cjk-chars
                    - words
                blufChars:
                  type: integer
                  minimum: 0
                itemsIn:
                  type: integer
                  exclusiveMinimum: 0
                itemsUsed:
                  type: integer
                  exclusiveMinimum: 0
              required:
                - bodyLength
                - bodyUnit
                - blufChars
                - itemsIn
                - itemsUsed
              additionalProperties: false
          required:
            - ok
            - draftKind
            - bluf
            - readerQuestion
            - provisionalLead
            - draftNotice
            - keyPoints
            - caveats
            - notDecided
            - conflicts
            - unknowns
            - risks
            - omittedForAudience
            - distributionFlags
            - sentenceMap
            - stats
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
                    - S020_INPUT_INVALID
                    - S020_BLUF_UNSUPPORTED
                    - S020_INSUFFICIENT_POINTS
                    - S020_BUDGET_UNSATISFIABLE
                    - S020_DEPENDENCY_UNAVAILABLE
                retryable:
                  type: boolean
                detail:
                  type: string
              required:
                - code
                - retryable
                - detail
              additionalProperties: false
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S020 preliminary executive briefing candidate

Call brief(input) in scripts/brief.cjs for self or team audited-claim drafts. Preserve claim IDs and required caveats.

Direct chat renders unverified preliminary material with no BLUF. Workflow requires verified report access that this candidate does not provide.

Select eligible points in source order that fit the required notice and caveats; never trim those caveats.

Reject unsupported input without producing a brief. This candidate does not publish, distribute or approve any brief.
