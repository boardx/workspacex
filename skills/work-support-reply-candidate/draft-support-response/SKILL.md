---
name: draft-support-response
version: 1.0.1
capability_id: WX-WORK-S188
metadata:
  work:
    stableId: S188
    evalSuiteId: S188
    domain: Customer Success
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S188-draft-support-response.md
        commit: cc982b5d4edec83a0e8209a6eda9fd1a874eff5c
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
        source:
          type: object
          properties:
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - versionId
            - sha256
          additionalProperties: false
        asks:
          type: array
          items:
            type: object
            properties:
              askId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,160}$
              kind:
                type: string
                enum:
                  - product-steps
                  - resolution-status
            required:
              - askId
              - kind
            additionalProperties: false
          minItems: 1
          maxItems: 2
      required:
        - syntheticOnly
        - source
        - asks
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        status:
          type: string
          const: draft
        source:
          type: object
          properties:
            versionId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,160}$
            sha256:
              type: string
              pattern: ^[a-f0-9]{64}$
          required:
            - versionId
            - sha256
          additionalProperties: false
        channel:
          type: string
          const: email
        body:
          type: string
          minLength: 1
        asks:
          type: array
          items:
            type: object
            properties:
              askId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,160}$
              disposition:
                type: string
                const: cannot-answer-yet
              reason:
                type: string
                const: approved-source-missing
            required:
              - askId
              - disposition
              - reason
            additionalProperties: false
          minItems: 1
          maxItems: 2
        factSlots:
          type: array
          items:
            type: object
            properties:
              slotId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,160}$
              source:
                type: string
                const: unfilled
            required:
              - slotId
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 2
        commitments:
          type: array
          items:
            not: {}
          maxItems: 0
        kbLinksUsed:
          type: array
          items:
            not: {}
          maxItems: 0
        internalNotes:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                const: unfilled-slot
              text:
                type: string
                minLength: 1
            required:
              - kind
              - text
            additionalProperties: false
          minItems: 1
          maxItems: 2
        needsHumanReview:
          type: boolean
          const: true
        sent:
          type: boolean
          const: false
      required:
        - status
        - source
        - channel
        - body
        - asks
        - factSlots
        - commitments
        - kbLinksUsed
        - internalNotes
        - needsHumanReview
        - sent
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S188 synthetic support-reply candidate

Call draft(request) from scripts/draft.cjs with server-verified synthetic issue labels.

No source facts, dates, links or commitments are inferred. Preserve unfilled slots and keep human review required.

The output is a trial draft. Never send or write a ticket.
