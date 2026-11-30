---
name: nda-review
version: 0.1.0
capability_id: WX-WORK-S104
metadata:
  work:
    stableId: S104
    evalSuiteId: S104
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S104-nda-review.md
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
          const: triage-nda-obligations
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        nda:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            partyIds:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: string
                  minLength: 1
                  maxLength: 80
                - type: string
                  minLength: 1
                  maxLength: 80
            obligations:
              type: array
              items:
                type: object
                properties:
                  receivingPartyId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  term:
                    anyOf:
                      - type: object
                        properties:
                          kind:
                            type: string
                            const: fixed-days
                          days:
                            type: integer
                            exclusiveMinimum: 0
                            maximum: 36500
                        required:
                          - kind
                          - days
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            type: string
                            const: indefinite
                        required:
                          - kind
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            type: string
                            const: unstated
                        required:
                          - kind
                        additionalProperties: false
                  anchor:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 1000
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                required:
                  - receivingPartyId
                  - term
                  - anchor
                additionalProperties: false
              maxItems: 30
          required:
            - source
            - partyIds
            - obligations
          additionalProperties: false
        checklist:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            requireBothDirections:
              type: boolean
            maxFixedDays:
              type: integer
              exclusiveMinimum: 0
              maximum: 36500
          required:
            - source
            - jurisdiction
            - requireBothDirections
            - maxFixedDays
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - nda
        - checklist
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
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-review
            - blocked-overlay
        obligationMatrix:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: object
              properties:
                receivingPartyId:
                  type: string
                  minLength: 1
                  maxLength: 80
                status:
                  type: string
                  enum:
                    - within-limit
                    - over-limit
                    - indefinite
                    - unstated
                    - missing
                    - conflicting
                    - overlay-mismatch
                term:
                  anyOf:
                    - anyOf:
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: fixed-days
                            days:
                              type: integer
                              exclusiveMinimum: 0
                              maximum: 36500
                          required:
                            - kind
                            - days
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: indefinite
                          required:
                            - kind
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: unstated
                          required:
                            - kind
                          additionalProperties: false
                    - type: "null"
                anchors:
                  type: array
                  items:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 1000
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                  maxItems: 30
              required:
                - receivingPartyId
                - status
                - term
                - anchors
              additionalProperties: false
            - type: object
              properties:
                receivingPartyId:
                  type: string
                  minLength: 1
                  maxLength: 80
                status:
                  type: string
                  enum:
                    - within-limit
                    - over-limit
                    - indefinite
                    - unstated
                    - missing
                    - conflicting
                    - overlay-mismatch
                term:
                  anyOf:
                    - anyOf:
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: fixed-days
                            days:
                              type: integer
                              exclusiveMinimum: 0
                              maximum: 36500
                          required:
                            - kind
                            - days
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: indefinite
                          required:
                            - kind
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              type: string
                              const: unstated
                          required:
                            - kind
                          additionalProperties: false
                    - type: "null"
                anchors:
                  type: array
                  items:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 1000
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                  maxItems: 30
              required:
                - receivingPartyId
                - status
                - term
                - anchors
              additionalProperties: false
        evidence:
          type: object
          properties:
            nda:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            checklist:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - nda
            - checklist
          additionalProperties: false
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-normalized-confidentiality-obligations
        unknowns:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 2
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - confirm-direction
              - confirm-terms
              - review-duration
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            directionality:
              type: string
              enum:
                - both-directions-evidenced
                - one-direction-evidenced
                - unknown
            requiredDirectionsEvidenced:
              type: boolean
          required:
            - overlayMatches
            - directionality
            - requiredDirectionsEvidenced
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - direction-unverified
              - terms-unresolved
              - duration-check
          maxItems: 4
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - obligationMatrix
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

# S104 synthetic NDA obligation triage

Call triage(input) in scripts/triage.cjs with synthetic confidentiality obligations and the explicitly selected review checklist.

Preserve direction and source anchors. Treat unstated terms, missing directions and conflicting duration evidence as unresolved. Compare only explicit days to the supplied checklist threshold.

Suppress quotations if the jurisdiction overlay mismatches. Always wait for human review.
