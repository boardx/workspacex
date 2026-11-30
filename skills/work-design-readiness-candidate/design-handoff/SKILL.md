---
name: design-handoff
version: 1.1.0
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
        requirementPriorities:
          type: array
          maxItems: 100
          items:
            type: object
            properties:
              requirementId:
                type: string
                minLength: 1
                maxLength: 120
                pattern: \S
              priority:
                type: string
                enum:
                  - must
                  - should
                  - could
                  - wont
            required:
              - requirementId
              - priority
            additionalProperties: false
      required:
        - syntheticOnly
        - prototypeVersionId
        - requirementIds
        - screens
        - criteria
        - draftSlices
        - requirementPriorities
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: synthetic-draft-scope-check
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
        uncoveredMust:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          maxItems: 100
        uncoveredOther:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 120
            pattern: \S
          maxItems: 100
        scopeState:
          type: string
          enum:
            - blocked
            - with-gaps
            - clear
      required:
        - mode
        - prototypeVersionId
        - workItemDrafts
        - uncoveredRequirements
        - untracedElements
        - gapsAcceptedBy
        - uncoveredMust
        - uncoveredOther
        - scopeState
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S076 synthetic handoff scope check

Validate structured synthetic PRD and prototype mappings, then call trace(input) from scripts/trace.cjs. The method projects draft criteria and reports missing must requirements, other uncovered requirements and untraced nodes. Scope clear means this traceability slice found no omissions. It does not decide full design readiness, verify production sources, accept gaps, assign estimates or create tasks.
