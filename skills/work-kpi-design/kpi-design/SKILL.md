---
name: kpi-design
version: 1.0.1
capability_id: WX-WORK-S162
metadata:
  work:
    stableId: S162
    evalSuiteId: S162
    domain: Shared
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S162-kpi-design.md
        commit: 624f206b7495be52a2ce14a089a82251621bbbc2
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
          const: design-new
        objective:
          type: string
          minLength: 1
          maxLength: 2000
        reviewCadence:
          type: string
          enum:
            - daily
            - weekly
            - monthly
            - quarterly
        parent:
          type: object
          properties:
            kpiId:
              type: string
              pattern: ^[a-zA-Z0-9_-]{1,80}$
            name:
              type: string
              minLength: 1
              maxLength: 200
            unit:
              type: string
              minLength: 1
              maxLength: 200
            grain:
              type: string
              minLength: 1
              maxLength: 200
            intent:
              type: string
              minLength: 1
              maxLength: 200
          required:
            - kpiId
            - name
            - unit
            - grain
            - intent
          additionalProperties: false
        children:
          type: array
          items:
            type: object
            properties:
              kpiId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              name:
                type: string
                minLength: 1
                maxLength: 200
              unit:
                type: string
                minLength: 1
                maxLength: 200
              grain:
                type: string
                minLength: 1
                maxLength: 200
              intent:
                type: string
                minLength: 1
                maxLength: 200
            required:
              - kpiId
              - name
              - unit
              - grain
              - intent
            additionalProperties: false
          minItems: 2
          maxItems: 10
        tolerance:
          type: number
          minimum: 0
      required:
        - syntheticOnly
        - mode
        - objective
        - reviewCadence
        - parent
        - children
        - tolerance
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        mode:
          type: string
          const: design-new
        objective:
          type: string
        reviewCadence:
          type: string
          enum:
            - daily
            - weekly
            - monthly
            - quarterly
        nodes:
          type: array
          items:
            type: object
            properties:
              kpiId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              name:
                type: string
                minLength: 1
                maxLength: 200
              unit:
                type: string
                minLength: 1
                maxLength: 200
              grain:
                type: string
                minLength: 1
                maxLength: 200
              intent:
                type: string
                minLength: 1
                maxLength: 200
            required:
              - kpiId
              - name
              - unit
              - grain
              - intent
            additionalProperties: false
          minItems: 3
          maxItems: 11
        decompositionChecks:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              parent:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              children:
                type: array
                items:
                  type: string
                  pattern: ^[a-zA-Z0-9_-]{1,80}$
                minItems: 2
                maxItems: 10
              relation:
                type: string
                const: sum
              tolerance:
                type: number
                minimum: 0
            required:
              - checkId
              - parent
              - children
              - relation
              - tolerance
            additionalProperties: false
          minItems: 1
          maxItems: 1
        definitionRequests:
          type: array
          items:
            type: object
            properties:
              kpiId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              intent:
                type: string
                minLength: 1
                maxLength: 200
              grain:
                type: string
                minLength: 1
                maxLength: 200
              ambiguities:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 200
                minItems: 1
            required:
              - kpiId
              - intent
              - grain
              - ambiguities
            additionalProperties: false
          minItems: 3
          maxItems: 11
        handoff:
          type: string
          const: definitions-and-observations-required
      required:
        - mode
        - objective
        - reviewCadence
        - nodes
        - decompositionChecks
        - definitionRequests
        - handoff
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S162 synthetic KPI sum decomposition candidate

Validate input against the declared schema, then call design(request) from scripts/design.cjs.

Produce a structural sum check and definition requests. All nodes must have the same unit and observation grain.

Neither targets nor observed values are accepted. The candidate does not establish that groups are disjoint or complete.

A downstream S158 recomputation needs separately authorized exact definition references and frozen original observations. Review-existing, other relations and formal qualification remain pending.
