---
name: status-update
version: 1.0.1
capability_id: WX-WORK-S007
metadata:
  work:
    stableId: S007
    evalSuiteId: S007
    domain: Shared
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S007-status-update.md
        commit: 03010d014b3c5cca10de64e003c46071659ea609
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
        asOf:
          type: string
          pattern: ^\d{4}-\d{2}-\d{2}$
        toleranceWorkingDays:
          anyOf:
            - type: integer
              minimum: 0
              maximum: 365
            - type: "null"
        holidays:
          type: array
          items:
            type: string
            pattern: ^\d{4}-\d{2}-\d{2}$
          maxItems: 366
        item:
          anyOf:
            - type: object
              properties:
                state:
                  type: string
                  const: proposal
                id:
                  type: string
                  minLength: 1
                  maxLength: 120
              required:
                - state
                - id
              additionalProperties: false
            - type: object
              properties:
                state:
                  type: string
                  const: no-evidence
                id:
                  type: string
                  minLength: 1
                  maxLength: 120
                stale:
                  type: boolean
              required:
                - state
                - id
                - stale
              additionalProperties: false
            - type: object
              properties:
                state:
                  type: string
                  const: snapshot
                id:
                  type: string
                  minLength: 1
                  maxLength: 120
                evidenceRef:
                  type: string
                  minLength: 1
                  maxLength: 120
                status:
                  type: string
                  enum:
                    - inbox
                    - todo
                    - in_progress
                    - review
                    - done
                dueAt:
                  anyOf:
                    - type: string
                      pattern: ^\d{4}-\d{2}-\d{2}$
                    - type: "null"
                needsOwner:
                  type: boolean
                findings:
                  type: array
                  items:
                    type: string
                    enum:
                      - closure-unverified
                      - stale
                      - waiting-too-long
                  maxItems: 3
              required:
                - state
                - id
                - evidenceRef
                - status
                - dueAt
                - needsOwner
                - findings
              additionalProperties: false
      required:
        - syntheticOnly
        - asOf
        - toleranceWorkingDays
        - holidays
        - item
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        itemId:
          type: string
          minLength: 1
          maxLength: 120
        status:
          type: string
          enum:
            - unknown
            - needs-human-judgment
            - green
            - yellow
            - red
        ruleId:
          type: string
          enum:
            - SR-A0
            - SR-A1
            - SR-A2
            - SR-A3
            - SR-A4
            - SR-A5
            - SR-A6
            - SR-A7
            - SR-A8
        reason:
          anyOf:
            - type: string
              enum:
                - not-materialized
                - no-evidence
                - stale-evidence
                - no-due-date
                - tolerance-not-configured
            - type: "null"
        evidenceRef:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 120
            - type: "null"
        lateWorkingDays:
          anyOf:
            - type: integer
              minimum: 0
            - type: "null"
      required:
        - itemId
        - status
        - ruleId
        - reason
        - evidenceRef
        - lateWorkingDays
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S007 synthetic action-item status candidate

Validate input against the declared schema, then call statusUpdate(request) from scripts/status.cjs.

Apply SR-A0 through SR-A8 to a synthetic action-item snapshot. Date inputs are UTC calendar days with explicit holidays and Saturday/Sunday excluded.

Return the first matching rule and retain the supplied evidence reference. Input facts are not authoritative or permission-checked. Project, approval, cross-source evidence and publication remain pending.
