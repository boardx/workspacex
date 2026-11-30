---
name: meeting-prep
version: 1.0.1
capability_id: WX-WORK-S005
metadata:
  work:
    stableId: S005
    evalSuiteId: S005
    domain: Sales
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S005-meeting-prep.md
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
        meetingStage:
          type: string
          const: ongoing
        generatedAt:
          type: string
          format: date-time
        meetingRef:
          type: object
          properties:
            id:
              type: string
              minLength: 1
              maxLength: 120
            startAt:
              type: string
              format: date-time
          required:
            - id
            - startAt
          additionalProperties: false
        priorSummaryRefs:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
                minLength: 1
                maxLength: 120
              versionId:
                type: string
                minLength: 1
                maxLength: 120
              citationAnchor:
                type: string
                minLength: 1
                maxLength: 120
              accessibleAt:
                type: string
                format: date-time
            required:
              - sourceId
              - versionId
              - citationAnchor
              - accessibleAt
            additionalProperties: false
          maxItems: 20
        commitments:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
              text:
                type: string
                minLength: 1
                maxLength: 500
              owner:
                type: string
                enum:
                  - us
                  - them
              dueAt:
                type: string
                format: date-time
              recordedStatus:
                type: string
                enum:
                  - open
                  - done
                  - unknown
              ref:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  citationAnchor:
                    type: string
                    minLength: 1
                    maxLength: 120
                  accessibleAt:
                    type: string
                    format: date-time
                required:
                  - sourceId
                  - versionId
                  - citationAnchor
                  - accessibleAt
                additionalProperties: false
            required:
              - id
              - text
              - owner
              - recordedStatus
              - ref
            additionalProperties: false
          maxItems: 100
      required:
        - syntheticOnly
        - meetingStage
        - generatedAt
        - meetingRef
        - priorSummaryRefs
        - commitments
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: prior-commitment-ledger
        meetingStage:
          type: string
          const: ongoing
        meetingRef:
          type: object
          properties:
            id:
              type: string
              minLength: 1
              maxLength: 120
            startAt:
              type: string
              format: date-time
          required:
            - id
            - startAt
          additionalProperties: false
        generatedAt:
          type: string
          format: date-time
        validUntil:
          type: string
          format: date-time
        priorCommitments:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
                maxLength: 120
              text:
                type: string
                minLength: 1
                maxLength: 500
              owner:
                type: string
                enum:
                  - us
                  - them
              dueAt:
                type: string
                format: date-time
              ref:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 120
                  citationAnchor:
                    type: string
                    minLength: 1
                    maxLength: 120
                  accessibleAt:
                    type: string
                    format: date-time
                required:
                  - sourceId
                  - versionId
                  - citationAnchor
                  - accessibleAt
                additionalProperties: false
              status:
                type: string
                enum:
                  - open
                  - done
                  - overdue
                  - unknown
            required:
              - id
              - text
              - owner
              - ref
              - status
            additionalProperties: false
          maxItems: 100
        coverageGaps:
          type: array
          items:
            type: object
            properties:
              reason:
                type: string
                const: no-prior-summary
              detail:
                type: string
            required:
              - reason
              - detail
            additionalProperties: false
          maxItems: 1
      required:
        - scope
        - meetingStage
        - meetingRef
        - generatedAt
        - validUntil
        - priorCommitments
        - coverageGaps
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S005 synthetic ongoing-meeting commitment ledger

Validate the structured synthetic fixture and call prepare(input) in scripts/prepare.cjs.

Keep supplied citations, prioritize overdue internal commitments, and preserve unknown status and missing prior summaries.

Source references are fixture data; this candidate does not retrieve meetings, verify access or send anything.
