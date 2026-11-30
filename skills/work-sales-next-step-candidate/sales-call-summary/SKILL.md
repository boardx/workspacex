---
name: sales-call-summary
version: 1.0.1
capability_id: WX-WORK-S028
metadata:
  work:
    stableId: S028
    evalSuiteId: S028
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S028-sales-call-summary.md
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
        callStatus:
          type: string
          const: ended
        nextStepId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        segments:
          type: array
          items:
            type: object
            properties:
              segmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              side:
                type: string
                enum:
                  - us
                  - them
                  - unknown
              text:
                type: string
                minLength: 1
                maxLength: 1000
            required:
              - segmentId
              - side
              - text
            additionalProperties: false
          minItems: 1
          maxItems: 100
        annotations:
          type: array
          items:
            type: object
            properties:
              segmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              quote:
                type: string
                minLength: 1
                maxLength: 500
                pattern: \S
              posture:
                type: string
                enum:
                  - explicit-acceptance
                  - stated-commitment
                  - tentative
              dateAsStated:
                type: string
                pattern: ^\d{4}-\d{2}-\d{2}$
            required:
              - segmentId
              - quote
              - posture
            additionalProperties: false
          maxItems: 20
      required:
        - syntheticOnly
        - callStatus
        - nextStepId
        - segments
        - annotations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-next-step-evidence
        nextStepId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        status:
          type: string
          enum:
            - mutual-dated
            - mutual-undated
            - one-sided
            - none
        dateAsStated:
          anyOf:
            - type: string
              pattern: ^\d{4}-\d{2}-\d{2}$
            - type: "null"
        dateIssue:
          type: string
          enum:
            - none
            - missing-shared-date
            - conflicting-dates
        evidence:
          type: array
          items:
            type: object
            properties:
              segmentId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              quote:
                type: string
                minLength: 1
                maxLength: 500
                pattern: \S
              side:
                type: string
                enum:
                  - us
                  - them
            required:
              - segmentId
              - quote
              - side
            additionalProperties: false
          maxItems: 20
        annotationAuthority:
          type: string
          const: fixture-declared
        crmChangeProposals:
          type: array
          items:
            not: {}
          maxItems: 0
      required:
        - mode
        - nextStepId
        - status
        - dateAsStated
        - dateIssue
        - evidence
        - annotationAuthority
        - crmChangeProposals
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S028 synthetic call next-step check

Validate the structured synthetic fixture and call adjudicate(input) in scripts/next-step.cjs.

Use only fixture annotations that reference a matching verbatim quote and speaker side. A dated mutual result requires the same literal date on both sides.

This method does not infer agreement from free text, verify speaker identity, create CRM proposals, or draft outbound contact.
