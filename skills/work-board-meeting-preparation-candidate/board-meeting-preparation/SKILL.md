---
name: board-meeting-preparation
version: 1.0.1
capability_id: WX-WORK-S196
metadata:
  work:
    stableId: S196
    evalSuiteId: S196
    domain: Executive
    riskClass: high
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S196-board-meeting-preparation.md
        commit: f8ced9185840656a825185d21b778c2d77b95da9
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
        compatibility:
          type: string
          const: S196-synthetic-readiness-v1
        syntheticOnly:
          type: boolean
          const: true
        mode:
          type: string
          const: readiness-check
        meeting:
          type: object
          properties:
            meetingId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,100}$
            date:
              type: string
              format: date
          required:
            - meetingId
            - date
          additionalProperties: false
        asOf:
          type: string
          format: date
        governanceProfile:
          anyOf:
            - type: object
              properties:
                sourceRef:
                  type: string
                  pattern: ^[A-Za-z0-9_-]{1,100}$
                preReadCalendarDays:
                  type: integer
                  minimum: 0
                  maximum: 90
              required:
                - sourceRef
                - preReadCalendarDays
              additionalProperties: false
            - type: "null"
        materials:
          type: array
          items:
            type: object
            properties:
              materialId:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              ownerRole:
                type: string
                pattern: ^[A-Za-z0-9_-]{1,100}$
              status:
                type: string
                enum:
                  - not-started
                  - draft
                  - in-review
                  - final
              docRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  - type: "null"
            required:
              - materialId
              - ownerRole
              - status
              - docRef
            additionalProperties: false
          maxItems: 40
      required:
        - compatibility
        - syntheticOnly
        - mode
        - meeting
        - asOf
        - governanceProfile
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            draftStatus:
              type: string
              const: draft
            sensitivity:
              type: string
              const: board-confidential
            meetingId:
              type: string
              pattern: ^[A-Za-z0-9_-]{1,100}$
            asOf:
              type: string
              format: date
            preReadDeadline:
              anyOf:
                - type: string
                  format: date
                - type: "null"
            deadlineSourceRef:
              anyOf:
                - type: string
                  pattern: ^[A-Za-z0-9_-]{1,100}$
                - type: "null"
            readAhead:
              type: array
              items:
                type: object
                properties:
                  materialId:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  ownerRole:
                    type: string
                    pattern: ^[A-Za-z0-9_-]{1,100}$
                  status:
                    type: string
                    enum:
                      - not-started
                      - draft
                      - in-review
                      - final
                  docRef:
                    anyOf:
                      - type: string
                        pattern: ^[A-Za-z0-9_-]{1,100}$
                      - type: "null"
                  readiness:
                    type: string
                    enum:
                      - ready-for-review
                      - material-evidence-missing
                      - overdue
                      - due-today
                      - pending
                      - deadline-unknown
                required:
                  - materialId
                  - ownerRole
                  - status
                  - docRef
                  - readiness
                additionalProperties: false
              maxItems: 40
            governanceChecks:
              type: array
              minItems: 1
              maxItems: 1
              items:
                - type: object
                  properties:
                    check:
                      type: string
                      const: predeliver-period
                    state:
                      type: string
                      const: unknown
                  required:
                    - check
                    - state
                  additionalProperties: false
            limitations:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: string
                  const: no-delivery-evidence
                - type: string
                  const: no-governance-determination
          required:
            - ok
            - draftStatus
            - sensitivity
            - meetingId
            - asOf
            - preReadDeadline
            - deadlineSourceRef
            - readAhead
            - governanceChecks
            - limitations
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: false
            error:
              type: string
              enum:
                - BOARD_INPUT_INVALID
                - BOARD_MEETING_PAST
          required:
            - ok
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S196 synthetic board pre-read readiness

Call readiness(input) in scripts/readiness.cjs for a bounded synthetic meeting and pre-read worksheet.

Calculate a draft deadline only from the supplied profile. Track late or missing material without asserting delivery or governance compliance.

Keep the result confidential and provisional. This method does not create a resolution, approve, distribute, or schedule anything.
