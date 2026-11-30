---
name: demand-intake
version: 0.1.0
capability_id: WX-WORK-S120
metadata:
  work:
    stableId: S120
    evalSuiteId: S120
    domain: Legal & Compliance
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S120-demand-intake.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/claude-for-legal
        path: litigation-legal/skills/demand-intake/SKILL.md
        commit: 4a6c651889c97cc9140580363c73e0eb17379c2b
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: evolsb/claude-legal-skill
        path: skill.md
        commit: bca0d2e9d5ec81298ddfbfde78fa4f38fb4589b0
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
            packetId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: check-synthetic-demand-packet
          required:
            - projectId
            - packetId
            - intent
          additionalProperties: false
        request:
          type: object
          properties:
            kind:
              type: string
              enum:
                - demand-letter
                - information-request
            declaredRegion:
              anyOf:
                - type: string
                  enum:
                    - CN
                    - US
                - type: string
                  const: unknown
            receivedOn:
              anyOf:
                - type: string
                  pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                - type: "null"
            declaredReplyBy:
              anyOf:
                - type: object
                  properties:
                    date:
                      type: string
                      pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                    source:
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
                  required:
                    - date
                    - source
                  additionalProperties: false
                - type: "null"
            stewardRef:
              anyOf:
                - type: string
                  minLength: 1
                  maxLength: 100
                - type: "null"
          required:
            - kind
            - declaredRegion
            - receivedOn
            - declaredReplyBy
            - stewardRef
          additionalProperties: false
        policy:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            kind:
              type: string
              enum:
                - demand-letter
                - information-request
            region:
              type: string
              enum:
                - CN
                - US
            requiredSlots:
              type: array
              items:
                type: string
                enum:
                  - request-copy
                  - receipt-record
                  - scope-note
                  - issuer-reference
                  - supporting-index
              minItems: 1
              maxItems: 5
            source:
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
          required:
            - projectId
            - kind
            - region
            - requiredSlots
            - source
          additionalProperties: false
        materials:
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
              packetId:
                type: string
                minLength: 1
                maxLength: 100
              slot:
                type: string
                enum:
                  - request-copy
                  - receipt-record
                  - scope-note
                  - issuer-reference
                  - supporting-index
              source:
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
              status:
                type: string
                enum:
                  - readable-in-fixture
                  - needs-review
            required:
              - itemId
              - projectId
              - packetId
              - slot
              - source
              - status
            additionalProperties: false
          maxItems: 15
      required:
        - syntheticOnly
        - scope
        - request
        - policy
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            packetId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: check-synthetic-demand-packet
          required:
            - projectId
            - packetId
            - intent
          additionalProperties: false
        kind:
          type: string
          enum:
            - demand-letter
            - information-request
        state:
          type: string
          enum:
            - ready-for-administrative-review
            - held-for-review
        policySource:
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
        dates:
          type: object
          properties:
            receivedOn:
              anyOf:
                - type: string
                  pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                - type: "null"
            declaredReplyBy:
              anyOf:
                - type: object
                  properties:
                    date:
                      type: string
                      pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                    source:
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
                  required:
                    - date
                    - source
                  additionalProperties: false
                - type: "null"
          required:
            - receivedOn
            - declaredReplyBy
          additionalProperties: false
        checklist:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                enum:
                  - request-copy
                  - receipt-record
                  - scope-note
                  - issuer-reference
                  - supporting-index
              status:
                type: string
                enum:
                  - declared-readable
                  - missing
                  - conflicting
                  - pending-review
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    itemId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    source:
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
                    status:
                      type: string
                      enum:
                        - readable-in-fixture
                        - needs-review
                  required:
                    - itemId
                    - source
                    - status
                  additionalProperties: false
                maxItems: 15
            required:
              - slot
              - status
              - evidence
            additionalProperties: false
          minItems: 1
          maxItems: 5
        issues:
          type: array
          items:
            type: string
            enum:
              - region-unknown
              - policy-region-mismatch
              - received-date-unknown
              - reply-date-unstated
              - declared-date-order-conflict
              - steward-unknown
          maxItems: 6
        extraItemIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
          maxItems: 15
        validation:
          type: string
          const: checked-administrative-packet-scope-and-evidence-slots
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-intake-policy-only
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: source-authority-unverified
            - type: string
              const: no-legal-deadline-determined
        recommendation:
          type: string
          const: review-packet-and-resolve-evidence-gaps
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - kind
        - state
        - policySource
        - dates
        - checklist
        - issues
        - extraItemIds
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S120 synthetic administrative demand intake

Validate bounded synthetic intake fixtures and call reviewDemandPacket(input) in scripts/review.cjs.

Review packet scope, policy prerequisites and supplied date metadata only.

Do not interpret obligations or compute legal deadlines, respond, contact anyone or register a matter.
