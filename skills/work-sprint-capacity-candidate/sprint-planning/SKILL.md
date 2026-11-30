---
name: sprint-planning
version: 1.0.1
capability_id: WX-WORK-S070
metadata:
  work:
    stableId: S070
    evalSuiteId: S070
    domain: Product & Delivery
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S070-sprint-planning.md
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
        market:
          type: string
          enum:
            - US
            - CN
        startDate:
          type: string
          pattern: ^\d{4}-\d{2}-\d{2}$
        endDate:
          type: string
          pattern: ^\d{4}-\d{2}-\d{2}$
        hoursPerDay:
          type: number
          minimum: 4
          maximum: 10
        ceremonyHours:
          type: number
          minimum: 0
          maximum: 10000
        onCallDrag:
          type: number
          minimum: 0
          maximum: 1
        loadCeiling:
          type: number
          minimum: 0.6
          maximum: 0.85
        members:
          type: array
          items:
            type: object
            properties:
              principalId:
                type: string
                minLength: 1
                maxLength: 120
              allocation:
                type: number
                exclusiveMinimum: 0
                maximum: 1
              ptoDates:
                type: array
                items:
                  type: string
                  pattern: ^\d{4}-\d{2}-\d{2}$
                maxItems: 42
              onCallDates:
                type: array
                items:
                  type: string
                  pattern: ^\d{4}-\d{2}-\d{2}$
                maxItems: 42
              recurringMeetingHoursPerWeek:
                type: number
                minimum: 0
                maximum: 40
            required:
              - principalId
              - allocation
              - ptoDates
              - onCallDates
              - recurringMeetingHoursPerWeek
            additionalProperties: false
          minItems: 1
          maxItems: 50
        mustItems:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
                minLength: 1
                maxLength: 120
              estimateSource:
                type: string
                enum:
                  - team
                  - skill-proposed
                  - missing
            required:
              - candidateId
              - estimateSource
            additionalProperties: false
          maxItems: 100
      required:
        - syntheticOnly
        - market
        - startDate
        - endDate
        - ceremonyHours
        - members
        - mustItems
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: capacity-preflight
        capacity:
          type: object
          properties:
            basis:
              type: string
              const: cold-start
            unit:
              type: string
              const: person-days
            people:
              type: array
              items:
                type: object
                properties:
                  principalId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  workingDays:
                    type: number
                    minimum: 0
                    maximum: 10000
                  ptoDays:
                    type: number
                    minimum: 0
                    maximum: 10000
                  meetingDays:
                    type: number
                    minimum: 0
                    maximum: 10000
                  onCallDaysLost:
                    type: number
                    minimum: 0
                    maximum: 10000
                  allocation:
                    type: number
                    exclusiveMinimum: 0
                    maximum: 1
                  availablePersonDays:
                    type: number
                    minimum: 0
                    maximum: 10000
                  source:
                    type: string
                    const: declared-by-caller
                required:
                  - principalId
                  - workingDays
                  - ptoDays
                  - meetingDays
                  - onCallDaysLost
                  - allocation
                  - availablePersonDays
                  - source
                additionalProperties: false
              minItems: 1
              maxItems: 50
            capacity:
              type: number
              minimum: 0
              maximum: 10000
            loadCeiling:
              type: number
              const: 0.6
            committedLoadLimit:
              type: number
              minimum: 0
              maximum: 10000
          required:
            - basis
            - unit
            - people
            - capacity
            - loadCeiling
            - committedLoadLimit
          additionalProperties: false
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: undeclared-us-holidays-not-deducted
            - type: string
              const: roster-declared-by-caller
        risks:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: no-velocity-baseline
        needsEstimate:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
          maxItems: 100
      required:
        - mode
        - capacity
        - assumptions
        - risks
        - needsEstimate
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S070 synthetic cold-start capacity preflight

Validate the structured synthetic fixture and call preflight(input) in scripts/capacity.cjs.

Compute weekday capacity and required team estimates for caller-declared fixtures. Apply the cold-start limit regardless of the requested ceiling.

US weekday fallback only. This preflight does not resolve a CN calendar, attest a roster, approve a plan, select sprint scope, or write work items.
