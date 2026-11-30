---
name: sop-authoring
version: 0.1.0
capability_id: WX-WORK-S019
metadata:
  work:
    stableId: S019
    evalSuiteId: S019
    domain: Shared / Operations
    riskClass: high
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S019-sop-authoring.md
        commit: 3c89a009445f0aa2596ff2df68545c8f2cb8f1d6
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
        mode:
          type: string
          enum:
            - new
            - revise
        processName:
          type: string
          minLength: 1
          maxLength: 120
        sources:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - knowledge
                  - document
                  - artifact
                  - skill-output
              id:
                type: string
                minLength: 1
                maxLength: 160
              version:
                type: string
                minLength: 1
                maxLength: 160
            required:
              - kind
              - id
              - version
            additionalProperties: false
          minItems: 1
          maxItems: 50
        currentSopRef:
          type: object
          properties:
            kind:
              type: string
              enum:
                - knowledge
                - document
                - artifact
                - skill-output
            id:
              type: string
              minLength: 1
              maxLength: 160
            version:
              type: string
              minLength: 1
              maxLength: 160
          required:
            - kind
            - id
            - version
          additionalProperties: false
        improvementRefs:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - S011.countermeasure
                  - S018.node
              id:
                type: string
                minLength: 1
                maxLength: 160
            required:
              - kind
              - id
            additionalProperties: false
          maxItems: 100
          default: []
        audience:
          type: object
          properties:
            roles:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 160
              minItems: 1
              maxItems: 30
            literacy:
              type: string
              enum:
                - operator
                - specialist
            locale:
              type: string
              enum:
                - zh-CN
                - en-US
          required:
            - roles
            - literacy
            - locale
          additionalProperties: false
        materials:
          type: array
          items:
            type: object
            properties:
              ref:
                type: object
                properties:
                  kind:
                    type: string
                    enum:
                      - knowledge
                      - document
                      - artifact
                      - skill-output
                  id:
                    type: string
                    minLength: 1
                    maxLength: 160
                  version:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - kind
                  - id
                  - version
                additionalProperties: false
              processName:
                type: string
                minLength: 1
                maxLength: 120
              purpose:
                type: string
                maxLength: 2000
              scopeIn:
                type: array
                items:
                  type: string
                  maxLength: 2000
                maxItems: 30
              scopeOut:
                type: array
                items:
                  type: string
                  maxLength: 2000
                maxItems: 30
              trigger:
                type: string
                maxLength: 2000
              endState:
                type: string
                maxLength: 2000
              roles:
                type: array
                items:
                  type: object
                  properties:
                    role:
                      type: string
                      minLength: 1
                      maxLength: 160
                    raci:
                      type: object
                      additionalProperties:
                        type: string
                        enum:
                          - R
                          - A
                          - C
                          - I
                  required:
                    - role
                    - raci
                  additionalProperties: false
                minItems: 2
                maxItems: 30
              steps:
                type: array
                items:
                  type: object
                  properties:
                    id:
                      type: string
                      pattern: ^S[1-9]\d*$
                    performerRole:
                      type: string
                      minLength: 1
                      maxLength: 160
                    action:
                      type: string
                      maxLength: 2000
                    output:
                      type: string
                      maxLength: 2000
                    prerequisites:
                      type: array
                      items:
                        type: string
                        maxLength: 2000
                      maxItems: 30
                    record:
                      type: object
                      properties:
                        what:
                          type: string
                          maxLength: 2000
                        where:
                          type: string
                          maxLength: 2000
                      required:
                        - what
                        - where
                      additionalProperties: false
                    critical:
                      type: boolean
                    irreversible:
                      type: boolean
                    rollback:
                      type: string
                      maxLength: 2000
                    decision:
                      type: object
                      properties:
                        criterion:
                          type: string
                          maxLength: 2000
                        ifTrue:
                          type: string
                          minLength: 1
                          maxLength: 160
                        ifFalse:
                          type: string
                          minLength: 1
                          maxLength: 160
                      required:
                        - criterion
                        - ifTrue
                        - ifFalse
                      additionalProperties: false
                    changeOrigin:
                      type: object
                      properties:
                        kind:
                          type: string
                          enum:
                            - as-is
                            - S011.countermeasure
                            - S018.node
                        id:
                          type: string
                          minLength: 1
                          maxLength: 160
                      required:
                        - kind
                      additionalProperties: false
                    evidence:
                      type: array
                      items:
                        type: object
                        properties:
                          kind:
                            type: string
                            enum:
                              - knowledge
                              - document
                              - artifact
                              - skill-output
                          id:
                            type: string
                            minLength: 1
                            maxLength: 160
                          version:
                            type: string
                            minLength: 1
                            maxLength: 160
                        required:
                          - kind
                          - id
                          - version
                        additionalProperties: false
                      minItems: 1
                      maxItems: 50
                  required:
                    - id
                    - performerRole
                    - action
                    - output
                    - prerequisites
                    - critical
                    - irreversible
                    - evidence
                  additionalProperties: false
                minItems: 1
                maxItems: 100
              exceptions:
                type: array
                items:
                  type: object
                  properties:
                    scenario:
                      type: string
                      maxLength: 2000
                    response:
                      type: string
                      maxLength: 2000
                    escalateTo:
                      type: string
                      minLength: 1
                      maxLength: 160
                    evidence:
                      type: array
                      items:
                        type: object
                        properties:
                          kind:
                            type: string
                            enum:
                              - knowledge
                              - document
                              - artifact
                              - skill-output
                          id:
                            type: string
                            minLength: 1
                            maxLength: 160
                          version:
                            type: string
                            minLength: 1
                            maxLength: 160
                        required:
                          - kind
                          - id
                          - version
                        additionalProperties: false
                      minItems: 1
                      maxItems: 50
                  required:
                    - scenario
                    - response
                    - escalateTo
                    - evidence
                  additionalProperties: false
                maxItems: 100
              metrics:
                type: array
                items:
                  type: object
                  properties:
                    name:
                      type: string
                      minLength: 1
                      maxLength: 160
                    kpiRef:
                      type: string
                      minLength: 1
                      maxLength: 160
                    stepId:
                      type: string
                      minLength: 1
                      maxLength: 160
                    target:
                      anyOf:
                        - type: string
                          maxLength: 2000
                        - type: "null"
                    method:
                      type: string
                      maxLength: 2000
                  required:
                    - name
                    - target
                    - method
                  additionalProperties: false
                maxItems: 30
              glossary:
                type: array
                items:
                  type: object
                  properties:
                    term:
                      type: string
                      minLength: 1
                      maxLength: 160
                    definition:
                      type: string
                      maxLength: 2000
                  required:
                    - term
                    - definition
                  additionalProperties: false
                maxItems: 50
              documentOwnerRole:
                type: string
                minLength: 1
                maxLength: 160
              reviewCadence:
                type: string
                maxLength: 2000
            required:
              - ref
              - processName
              - purpose
              - scopeIn
              - scopeOut
              - trigger
              - endState
              - roles
              - steps
              - exceptions
              - metrics
              - glossary
              - documentOwnerRole
              - reviewCadence
            additionalProperties: false
          minItems: 1
          maxItems: 50
      required:
        - syntheticOnly
        - mode
        - processName
        - sources
        - audience
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        status:
          type: string
          const: draft
        readiness:
          type: string
          enum:
            - ready-for-review
            - blocked
        processName:
          type: string
          minLength: 1
          maxLength: 120
        purpose:
          type: string
          maxLength: 2000
        scopeIn:
          type: array
          items:
            type: string
            maxLength: 2000
        scopeOut:
          type: array
          items:
            type: string
            maxLength: 2000
        trigger:
          type: string
          maxLength: 2000
        endState:
          type: string
          maxLength: 2000
        roles:
          type: array
          items:
            type: object
            properties:
              role:
                type: string
                minLength: 1
                maxLength: 160
              raci:
                type: object
                additionalProperties:
                  type: string
                  enum:
                    - R
                    - A
                    - C
                    - I
            required:
              - role
              - raci
            additionalProperties: false
        roleMappings:
          type: array
          items:
            not: {}
          maxItems: 0
        steps:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                pattern: ^S[1-9]\d*$
              performerRole:
                type: string
                minLength: 1
                maxLength: 160
              action:
                type: string
                maxLength: 2000
              output:
                type: string
                maxLength: 2000
              prerequisites:
                type: array
                items:
                  type: string
                  maxLength: 2000
                maxItems: 30
              record:
                type: object
                properties:
                  what:
                    type: string
                    maxLength: 2000
                  where:
                    type: string
                    maxLength: 2000
                required:
                  - what
                  - where
                additionalProperties: false
              critical:
                type: boolean
              irreversible:
                type: boolean
              rollback:
                type: string
                maxLength: 2000
              decision:
                type: object
                properties:
                  criterion:
                    type: string
                    maxLength: 2000
                  ifTrue:
                    type: string
                    minLength: 1
                    maxLength: 160
                  ifFalse:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - criterion
                  - ifTrue
                  - ifFalse
                additionalProperties: false
              changeOrigin:
                type: object
                properties:
                  kind:
                    type: string
                    enum:
                      - as-is
                      - S011.countermeasure
                      - S018.node
                  id:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - kind
                additionalProperties: false
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      type: string
                      enum:
                        - knowledge
                        - document
                        - artifact
                        - skill-output
                    id:
                      type: string
                      minLength: 1
                      maxLength: 160
                    version:
                      type: string
                      minLength: 1
                      maxLength: 160
                  required:
                    - kind
                    - id
                    - version
                  additionalProperties: false
                minItems: 1
                maxItems: 50
            required:
              - id
              - performerRole
              - action
              - output
              - prerequisites
              - critical
              - irreversible
              - evidence
            additionalProperties: false
        exceptions:
          type: array
          items:
            type: object
            properties:
              scenario:
                type: string
                maxLength: 2000
              response:
                type: string
                maxLength: 2000
              escalateTo:
                type: string
                minLength: 1
                maxLength: 160
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      type: string
                      enum:
                        - knowledge
                        - document
                        - artifact
                        - skill-output
                    id:
                      type: string
                      minLength: 1
                      maxLength: 160
                    version:
                      type: string
                      minLength: 1
                      maxLength: 160
                  required:
                    - kind
                    - id
                    - version
                  additionalProperties: false
                minItems: 1
                maxItems: 50
            required:
              - scenario
              - response
              - escalateTo
              - evidence
            additionalProperties: false
        removedSteps:
          type: array
          items:
            type: object
            properties:
              formerId:
                type: string
                minLength: 1
                maxLength: 160
              reason:
                type: string
                maxLength: 2000
              changeOrigin:
                type: string
                minLength: 1
                maxLength: 160
            required:
              - formerId
              - reason
              - changeOrigin
            additionalProperties: false
        metrics:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
                minLength: 1
                maxLength: 160
              kpiRef:
                type: string
                minLength: 1
                maxLength: 160
              stepId:
                type: string
                minLength: 1
                maxLength: 160
              target:
                anyOf:
                  - type: string
                    maxLength: 2000
                  - type: "null"
              method:
                type: string
                maxLength: 2000
            required:
              - name
              - target
              - method
            additionalProperties: false
        approvalBlock:
          type: object
          properties:
            drafter:
              type: object
              properties:
                role:
                  type: string
                  minLength: 1
                  maxLength: 160
                signedBy:
                  type: "null"
                signedAt:
                  type: "null"
              required:
                - role
                - signedBy
                - signedAt
              additionalProperties: false
            reviewer:
              type: object
              properties:
                role:
                  type: string
                  minLength: 1
                  maxLength: 160
                signedBy:
                  type: "null"
                signedAt:
                  type: "null"
              required:
                - role
                - signedBy
                - signedAt
              additionalProperties: false
            approver:
              type: object
              properties:
                role:
                  type: string
                  minLength: 1
                  maxLength: 160
                signedBy:
                  type: "null"
                signedAt:
                  type: "null"
              required:
                - role
                - signedBy
                - signedAt
              additionalProperties: false
          required:
            - drafter
            - reviewer
            - approver
          additionalProperties: false
        glossary:
          type: array
          items:
            type: object
            properties:
              term:
                type: string
                minLength: 1
                maxLength: 160
              definition:
                type: string
                maxLength: 2000
            required:
              - term
              - definition
            additionalProperties: false
        gaps:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - boundary
                  - threshold
                  - role
                  - record
                  - exception
                  - conflict
                  - acceptance
              stepId:
                type: string
                minLength: 1
                maxLength: 160
              criterionId:
                type: string
                minLength: 1
                maxLength: 160
              question:
                type: string
                maxLength: 2000
            required:
              - kind
              - question
            additionalProperties: false
        complianceFlags:
          type: array
          items:
            type: object
            properties:
              code:
                type: string
                minLength: 1
                maxLength: 160
              note:
                type: string
                maxLength: 2000
            required:
              - code
              - note
            additionalProperties: false
        docControl:
          type: object
          properties:
            draftId:
              type: string
              minLength: 1
              maxLength: 160
            version:
              type: string
              minLength: 1
              maxLength: 160
            ownerRole:
              type: string
              minLength: 1
              maxLength: 160
            reviewCadence:
              type: string
              maxLength: 2000
            supersedes:
              type: string
              maxLength: 2000
          required:
            - draftId
            - version
            - ownerRole
            - reviewCadence
          additionalProperties: false
        provenance:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - knowledge
                  - document
                  - artifact
                  - skill-output
              id:
                type: string
                minLength: 1
                maxLength: 160
              version:
                type: string
                minLength: 1
                maxLength: 160
            required:
              - kind
              - id
              - version
            additionalProperties: false
          minItems: 1
          maxItems: 50
      required:
        - status
        - readiness
        - processName
        - purpose
        - scopeIn
        - scopeOut
        - trigger
        - endState
        - roles
        - roleMappings
        - steps
        - exceptions
        - removedSteps
        - metrics
        - approvalBlock
        - glossary
        - gaps
        - complianceFlags
        - docControl
        - provenance
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#

---
# Structured supplied-source SOP compiler — bounded candidate 0.1.0

Original deterministic method from the local S019 contract; no upstream text or standards copied. Compile supplied synthetic structured process material; no free-text extraction, source retrieval, source authorization, professional judgement, signature, regulatory conclusion, publication or production pin. Every source snapshot must match the reference set; source gaps never become invented steps or thresholds. Output is draft only, signatures null; hard invariants refuse invalid branches, roles, missing critical records and vague actions. Unknown boundaries/metrics remain explicit gaps. Arbitrary document parsing, role-name abstraction, source reconciliation, complete revision/removal semantics and exact S162 adapters are not implemented. This is not the full professional S019 or a verified role dependency.

Run scripts/compile.cjs with request.json in SKILL_SANDBOX_INPUT_DIR; output sop-draft.json in SKILL_SANDBOX_OUT_DIR. Caller-supplied materials are not proof of access: this supplied-material-only candidate is NOT an authorization bridge. Existing knowledge.read/document.parse permissions must be used by any future reference adapter; do not fetch a forbidden source or substitute summaries. No tools are granted here. The new package remains pending review; never auto-install, qualify, approve or publish it.
