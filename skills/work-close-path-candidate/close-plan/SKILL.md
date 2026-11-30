---
name: close-plan
version: 1.0.1
capability_id: WX-WORK-S032
metadata:
  work:
    stableId: S032
    evalSuiteId: S032
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S032-close-plan.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - en-US
      - zh-CN
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        syntheticOnly:
          type: boolean
          const: true
        asOf:
          type: string
          minLength: 10
          maxLength: 10
          format: date
        targetSignDate:
          type: string
          minLength: 10
          maxLength: 10
          format: date
        workingDates:
          type: array
          items:
            type: string
            minLength: 10
            maxLength: 10
            format: date
          minItems: 1
          maxItems: 366
        completionEvidenceIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
            pattern: ^[a-zA-Z0-9_-]+$
          maxItems: 100
        steps:
          type: array
          items:
            type: object
            properties:
              rowId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              responsibility:
                type: string
                enum:
                  - us
                  - them
              dependsOn:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                  pattern: ^[a-zA-Z0-9_-]+$
                maxItems: 20
              durationDays:
                anyOf:
                  - type: integer
                    minimum: 1
                    maximum: 90
                  - type: "null"
              status:
                type: string
                enum:
                  - open
                  - reported-done
              completionEvidenceId:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                    pattern: ^[a-zA-Z0-9_-]+$
                  - type: "null"
            required:
              - rowId
              - responsibility
              - dependsOn
              - durationDays
              - status
              - completionEvidenceId
            additionalProperties: false
          minItems: 1
          maxItems: 50
      required:
        - syntheticOnly
        - asOf
        - targetSignDate
        - workingDates
        - completionEvidenceIds
        - steps
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-close-path-preflight
        feasibility:
          type: string
          enum:
            - feasible
            - infeasible
            - indeterminate
        targetSignDate:
          type: string
          minLength: 10
          maxLength: 10
          format: date
        earliestSignDate:
          anyOf:
            - type: string
              minLength: 10
              maxLength: 10
              format: date
            - type: "null"
        rows:
          type: array
          items:
            type: object
            properties:
              rowId:
                type: string
                minLength: 1
                maxLength: 100
                pattern: ^[a-zA-Z0-9_-]+$
              responsibility:
                type: string
                enum:
                  - us
                  - them
              earliestFinish:
                anyOf:
                  - type: string
                    minLength: 10
                    maxLength: 10
                    format: date
                  - type: "null"
              status:
                type: string
                enum:
                  - open
                  - done
                  - done-unverified
              unresolved:
                anyOf:
                  - type: string
                    enum:
                      - missing-duration
                      - upstream-unresolved
                      - calendar-exhausted
                  - type: "null"
            required:
              - rowId
              - responsibility
              - earliestFinish
              - status
              - unresolved
            additionalProperties: false
          minItems: 1
          maxItems: 50
        approvalGranted:
          type: boolean
          const: false
        crmChangeProposals:
          type: array
          items:
            not: {}
          maxItems: 0
      required:
        - mode
        - feasibility
        - targetSignDate
        - earliestSignDate
        - rows
        - approvalGranted
        - crmChangeProposals
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S032 synthetic close-path schedule

Validate the structured synthetic fixture and call schedule(input) in scripts/schedule.cjs.

Forward schedule synthetic mutual steps on the supplied working dates, rejecting cycles and exposing missing duration or missing completion evidence.

This preview cannot approve an opportunity, select an actual close date, write CRM data, or contact anyone.
