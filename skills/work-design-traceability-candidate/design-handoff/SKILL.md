---
name: design-handoff
version: 1.0.1
capability_id: WX-WORK-S076
metadata:
  work:
    stableId: S076
    evalSuiteId: S076
    domain: Product / Design
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S076-design-handoff.md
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
        prototypeVersionId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        requirementIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          minItems: 1
          maxItems: 100
        screens:
          type: array
          items:
            type: object
            properties:
              screenIndex:
                type: integer
                minimum: 0
                maximum: 999
              nodes:
                type: array
                items:
                  type: object
                  properties:
                    nodeId:
                      type: string
                      minLength: 1
                      maxLength: 120
                      pattern: \S
                    requirementIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 120
                        pattern: \S
                      maxItems: 100
                  required:
                    - nodeId
                    - requirementIds
                  additionalProperties: false
                minItems: 1
                maxItems: 100
            required:
              - screenIndex
              - nodes
            additionalProperties: false
          minItems: 1
          maxItems: 25
        criteria:
          type: array
          items:
            type: object
            properties:
              criterionId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              requirementId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              screenIndex:
                type: integer
                minimum: 0
                maximum: 999
              nodeIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                minItems: 1
                maxItems: 100
            required:
              - criterionId
              - requirementId
              - screenIndex
              - nodeIds
            additionalProperties: false
          minItems: 1
          maxItems: 100
        draftSlices:
          type: array
          items:
            type: object
            properties:
              draftId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              kind:
                type: string
                enum:
                  - vertical-slice
                  - shared-component
              title:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              criterionIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                minItems: 1
                maxItems: 100
            required:
              - draftId
              - kind
              - title
              - criterionIds
            additionalProperties: false
          minItems: 1
          maxItems: 100
      required:
        - syntheticOnly
        - prototypeVersionId
        - requirementIds
        - screens
        - criteria
        - draftSlices
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-draft-traceability
        prototypeVersionId:
          type: string
          minLength: 1
          maxLength: 120
          pattern: \S
        workItemDrafts:
          type: array
          items:
            type: object
            properties:
              draftId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              kind:
                type: string
                enum:
                  - vertical-slice
                  - shared-component
              title:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              criterionIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                minItems: 1
                maxItems: 100
              requirementIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                minItems: 1
                maxItems: 100
              screenIndexes:
                type: array
                items:
                  type: integer
                  minimum: 0
                  maximum: 999
                minItems: 1
                maxItems: 25
              nodeIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 120
                  pattern: \S
                minItems: 1
                maxItems: 100
            required:
              - draftId
              - kind
              - title
              - criterionIds
              - requirementIds
              - screenIndexes
              - nodeIds
            additionalProperties: false
          minItems: 1
          maxItems: 100
        uncoveredRequirements:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          maxItems: 100
        untracedElements:
          type: array
          items:
            type: object
            properties:
              screenIndex:
                type: integer
                minimum: 0
                maximum: 999
              nodeId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
            required:
              - screenIndex
              - nodeId
            additionalProperties: false
          maxItems: 2500
        gapsAcceptedBy:
          type: "null"
      required:
        - mode
        - prototypeVersionId
        - workItemDrafts
        - uncoveredRequirements
        - untracedElements
        - gapsAcceptedBy
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S076 synthetic draft traceability

Validate the structured synthetic fixture and call trace(input) in scripts/trace.cjs.

Project fixture criterion references to known requirement IDs, screen indices, and nodes. Decline unmapped criteria and overlapping vertical-slice nodes.

Use structured synthetic snapshots only. This does not verify a real frozen prototype or PRD, decide readiness, approve gaps, or create tasks.
