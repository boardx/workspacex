---
name: meeting-scheduling
version: 0.1.0
capability_id: WX-WORK-S027
metadata:
  work:
    stableId: S027
    evalSuiteId: S027
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S027-meeting-scheduling.md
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
        mode:
          type: string
          const: propose
        availabilitySource:
          type: string
          const: stated
        computedAt:
          type: string
          format: date-time
        organizerTimezone:
          type: string
          minLength: 1
          maxLength: 80
        window:
          type: object
          properties:
            start:
              type: string
              format: date-time
            end:
              type: string
              format: date-time
          required:
            - start
            - end
          additionalProperties: false
        durationMinutes:
          type: integer
          minimum: 15
          maximum: 180
        attendees:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
                minLength: 1
                maxLength: 120
              side:
                type: string
                enum:
                  - us
                  - them
              required:
                type: boolean
              workingFree:
                type: array
                items:
                  type: object
                  properties:
                    start:
                      type: string
                      format: date-time
                    end:
                      type: string
                      format: date-time
                  required:
                    - start
                    - end
                  additionalProperties: false
                maxItems: 70
              busy:
                type: array
                items:
                  type: object
                  properties:
                    start:
                      type: string
                      format: date-time
                    end:
                      type: string
                      format: date-time
                  required:
                    - start
                    - end
                  additionalProperties: false
                maxItems: 70
            required:
              - key
              - side
              - required
              - workingFree
              - busy
            additionalProperties: false
          minItems: 2
          maxItems: 12
      required:
        - syntheticOnly
        - mode
        - availabilitySource
        - computedAt
        - organizerTimezone
        - window
        - durationMinutes
        - attendees
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: availability-only
        status:
          type: string
          enum:
            - draft-only
            - no-common-availability
        availabilitySource:
          type: string
          const: stated
        slots:
          type: array
          items:
            type: object
            properties:
              startUtc:
                type: string
                format: date-time
              endUtc:
                type: string
                format: date-time
              organizerLocalDate:
                type: string
                pattern: ^\d{4}-\d{2}-\d{2}$
            required:
              - startUtc
              - endUtc
              - organizerLocalDate
            additionalProperties: false
          maxItems: 3
        calendarVerified:
          type: boolean
          const: false
        humanApprovalGranted:
          type: boolean
          const: false
      required:
        - mode
        - status
        - availabilitySource
        - slots
        - calendarVerified
        - humanApprovalGranted
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S027 synthetic stated meeting availability

Validate the structured synthetic fixture and call availability(input) in scripts/availability.cjs.

Intersect declared working-free windows after busy exclusions and the two-hour lead time. Prefer multiple organizer-local dates.

Working-free windows are synthetic and already incorporate local working-day and holiday constraints. This candidate cannot read calendars, resolve contact information, send an invite, or book.
