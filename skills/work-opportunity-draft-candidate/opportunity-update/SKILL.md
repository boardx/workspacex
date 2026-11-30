---
name: opportunity-update
version: 1.0.1
capability_id: WX-WORK-S029
metadata:
  work:
    stableId: S029
    evalSuiteId: S029
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S029-opportunity-update.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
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
        opportunityRef:
          type: string
          minLength: 1
          maxLength: 160
          pattern: \S
        baselineSource:
          type: string
          const: caller-supplied
        baseline:
          type: object
          properties:
            closeDate:
              anyOf:
                - type: string
                  maxLength: 400
                - type: "null"
            nextStep:
              anyOf:
                - type: string
                  maxLength: 400
                - type: "null"
          required:
            - closeDate
            - nextStep
          additionalProperties: false
        proposals:
          type: array
          items:
            type: object
            properties:
              proposalId:
                type: string
                minLength: 1
                maxLength: 160
                pattern: \S
              field:
                type: string
                enum:
                  - closeDate
                  - nextStep
              to:
                type: string
                maxLength: 400
              proposedFrom:
                anyOf:
                  - type: string
                    maxLength: 400
                  - type: "null"
              source:
                type: object
                properties:
                  origin:
                    type: string
                    enum:
                      - call-summary
                      - user-instruction
                      - skill-proposal
                      - content-derived
                  evidenceRefId:
                    type: string
                    minLength: 1
                    maxLength: 160
                    pattern: \S
                required:
                  - origin
                  - evidenceRefId
                additionalProperties: false
            required:
              - proposalId
              - field
              - to
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 50
      required:
        - syntheticOnly
        - opportunityRef
        - baselineSource
        - baseline
        - proposals
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: offline-draft
        opportunityRef:
          type: string
          minLength: 1
          maxLength: 160
          pattern: \S
        baselineSource:
          type: string
          const: caller-supplied
        fields:
          type: array
          items:
            type: object
            properties:
              field:
                type: string
                enum:
                  - closeDate
                  - nextStep
              before:
                anyOf:
                  - type: string
                    maxLength: 400
                  - type: "null"
              proposals:
                type: array
                items:
                  type: object
                  properties:
                    proposalId:
                      type: string
                      minLength: 1
                      maxLength: 160
                      pattern: \S
                    field:
                      type: string
                      enum:
                        - closeDate
                        - nextStep
                    to:
                      type: string
                      maxLength: 400
                    proposedFrom:
                      anyOf:
                        - type: string
                          maxLength: 400
                        - type: "null"
                    source:
                      type: object
                      properties:
                        origin:
                          type: string
                          enum:
                            - call-summary
                            - user-instruction
                            - skill-proposal
                            - content-derived
                        evidenceRefId:
                          type: string
                          minLength: 1
                          maxLength: 160
                          pattern: \S
                      required:
                        - origin
                        - evidenceRefId
                      additionalProperties: false
                  required:
                    - proposalId
                    - field
                    - to
                    - source
                  additionalProperties: false
                minItems: 1
                maxItems: 50
              status:
                type: string
                enum:
                  - invalid-value
                  - stale-proposal
                  - conflict
                  - no-op
                  - field-not-writable
              approval:
                type: object
                properties:
                  requires:
                    type: string
                    const: per-field
                  unattendedAllowed:
                    type: boolean
                    const: false
                required:
                  - requires
                  - unattendedAllowed
                additionalProperties: false
            required:
              - field
              - before
              - proposals
              - status
              - approval
            additionalProperties: false
          minItems: 1
          maxItems: 2
        writableCount:
          type: number
          const: 0
        effectState:
          type: string
          const: proposed-not-applied
      required:
        - mode
        - opportunityRef
        - baselineSource
        - fields
        - writableCount
        - effectState
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S029 synthetic offline opportunity change draft

Validate the structured synthetic fixture and call draft(input) in scripts/draft.cjs.

Compare declared close date and next-step proposals to the offline baseline. Retain evidence and expose invalid, stale, conflicting and no-op proposals.

The caller-supplied baseline never yields writable changes. This package does not query or modify a CRM, authorize an approval, or contact anyone.
