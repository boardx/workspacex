---
name: dpa-review
version: 0.1.0
capability_id: WX-WORK-S106
metadata:
  work:
    stableId: S106
    evalSuiteId: S106
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S106-dpa-review.md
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
          const: compare-dpa-processing-controls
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
        agreement:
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
            flows:
              type: array
              items:
                type: object
                properties:
                  flowId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  receivingRegion:
                    anyOf:
                      - type: string
                        pattern: ^[A-Z]{2}$
                      - type: "null"
                  retentionDays:
                    anyOf:
                      - type: integer
                        minimum: 0
                        maximum: 36500
                      - type: "null"
                  deletionRecord:
                    type:
                      - boolean
                      - "null"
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
                  - flowId
                  - receivingRegion
                  - retentionDays
                  - deletionRecord
                  - anchor
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - flows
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
            flows:
              type: array
              items:
                type: object
                properties:
                  flowId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  allowedReceivingRegions:
                    type: array
                    items:
                      type: string
                      pattern: ^[A-Z]{2}$
                    minItems: 1
                    maxItems: 15
                  maxRetentionDays:
                    type: integer
                    minimum: 0
                    maximum: 36500
                  requireDeletionRecord:
                    type: boolean
                required:
                  - flowId
                  - allowedReceivingRegions
                  - maxRetentionDays
                  - requireDeletionRecord
                additionalProperties: false
              minItems: 1
              maxItems: 20
          required:
            - source
            - jurisdiction
            - flows
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - agreement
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
        evidence:
          type: object
          properties:
            agreement:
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
            - agreement
            - checklist
          additionalProperties: false
        processingMatrix:
          type: array
          items:
            type: object
            properties:
              flowId:
                type: string
                minLength: 1
                maxLength: 80
              coverage:
                type: string
                enum:
                  - declared
                  - missing
                  - conflicting
                  - overlay-mismatch
              controls:
                type: object
                properties:
                  receivingRegion:
                    type: string
                    enum:
                      - matches
                      - deviation
                      - unknown
                      - not-required
                      - blocked
                  retention:
                    type: string
                    enum:
                      - matches
                      - deviation
                      - unknown
                      - not-required
                      - blocked
                  deletionRecord:
                    type: string
                    enum:
                      - matches
                      - deviation
                      - unknown
                      - not-required
                      - blocked
                required:
                  - receivingRegion
                  - retention
                  - deletionRecord
                additionalProperties: false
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
                maxItems: 40
            required:
              - flowId
              - coverage
              - controls
              - anchors
            additionalProperties: false
          minItems: 1
          maxItems: 20
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-declarations-compared-to-checklist
        unknownFlowIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 20
        outsideChecklistFlowIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 40
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - confirm-processing-details
              - review-checklist-deviations
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            everyFlowDeclared:
              type: boolean
          required:
            - overlayMatches
            - everyFlowDeclared
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - processing-unknown
              - checklist-deviation
          maxItems: 3
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - processingMatrix
        - assumptions
        - unknownFlowIds
        - outsideChecklistFlowIds
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S106 synthetic data processing agreement comparison

Call compare(input) in scripts/compare.cjs with synthetic declared processing flows and a fixed jurisdiction checklist.

Compare receiving region, retention and deletion evidence. Keep missing and competing declarations unresolved and cite their anchors.

Block a mismatched jurisdiction overlay without quotations. Return review evidence only and wait for a human decision.
