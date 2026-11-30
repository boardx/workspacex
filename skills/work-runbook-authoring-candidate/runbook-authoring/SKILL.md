---
name: runbook-authoring
version: 0.1.0
capability_id: WX-WORK-S149
metadata:
  work:
    stableId: S149
    evalSuiteId: S149
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S149-runbook-authoring.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: operations/skills/process-optimization/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: n8n-io/n8n
        path: packages/nodes-base/nodes/CompareDatasets/CompareDatasets.node.ts
        commit: 3b62dc8dfa815c2bc1ee9f20d5ac6a2e565f7d43
        license: Sustainable Use License
        strategy: reference-only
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
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            procedureId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: author-internal-document-handoff-runbook
          required:
            - projectId
            - procedureId
            - intent
          additionalProperties: false
        title:
          type: string
          minLength: 1
          maxLength: 200
        entryCondition:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 200
            - type: "null"
        prerequisites:
          type: array
          items:
            type: object
            properties:
              prerequisiteId:
                type: string
                minLength: 1
                maxLength: 100
              label:
                type: string
                minLength: 1
                maxLength: 200
              source:
                anyOf:
                  - type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - sourceId
                      - versionId
                      - sha256
                      - anchor
                    additionalProperties: false
                  - type: "null"
            required:
              - prerequisiteId
              - label
              - source
            additionalProperties: false
          maxItems: 12
        checks:
          type: array
          items:
            type: object
            properties:
              stepId:
                type: string
                minLength: 1
                maxLength: 100
              kind:
                type: string
                enum:
                  - locate-prepared-file
                  - verify-required-fields
                  - confirm-reviewer
                  - final-review
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              dependsOn:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 12
              source:
                anyOf:
                  - type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - sourceId
                      - versionId
                      - sha256
                      - anchor
                    additionalProperties: false
                  - type: "null"
            required:
              - stepId
              - kind
              - ownerRef
              - dependsOn
              - source
            additionalProperties: false
          minItems: 2
          maxItems: 40
      required:
        - syntheticOnly
        - scope
        - title
        - entryCondition
        - prerequisites
        - checks
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 160
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 100
            procedureId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: author-internal-document-handoff-runbook
          required:
            - projectId
            - procedureId
            - intent
          additionalProperties: false
        title:
          type: string
          minLength: 1
          maxLength: 200
        state:
          type: string
          enum:
            - draft-ready-for-review
            - draft-needs-author-input
        entryCondition:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 200
            - type: "null"
        prerequisites:
          type: array
          items:
            type: object
            properties:
              prerequisiteId:
                type: string
                minLength: 1
                maxLength: 100
              label:
                type: string
                minLength: 1
                maxLength: 200
              source:
                anyOf:
                  - type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - sourceId
                      - versionId
                      - sha256
                      - anchor
                    additionalProperties: false
                  - type: "null"
            required:
              - prerequisiteId
              - label
              - source
            additionalProperties: false
          maxItems: 12
        orderedChecks:
          type: array
          items:
            type: object
            properties:
              stepId:
                type: string
                minLength: 1
                maxLength: 100
              kind:
                type: string
                enum:
                  - locate-prepared-file
                  - verify-required-fields
                  - confirm-reviewer
                  - final-review
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              dependsOn:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 12
              source:
                anyOf:
                  - type: object
                    properties:
                      sourceId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      versionId:
                        type: string
                        minLength: 1
                        maxLength: 100
                      sha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 100
                    required:
                      - sourceId
                      - versionId
                      - sha256
                      - anchor
                    additionalProperties: false
                  - type: "null"
              verification:
                type: string
                enum:
                  - file-version-matches
                  - required-fields-present
                  - named-reviewer-confirmed
                  - human-review-recorded
            required:
              - stepId
              - kind
              - ownerRef
              - dependsOn
              - source
              - verification
            additionalProperties: false
          minItems: 2
          maxItems: 40
        gaps:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    type: string
                    const: entry-condition-unknown
                required:
                  - kind
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: prerequisite-source-unknown
                  prerequisiteId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - kind
                  - prerequisiteId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: check-owner-unknown
                  stepId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - kind
                  - stepId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: check-source-unknown
                  stepId:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - kind
                  - stepId
                additionalProperties: false
          maxItems: 93
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-document-handoff-only
        validation:
          type: string
          const: validated-step-dependencies-and-final-review
        recommendation:
          type: string
          enum:
            - resolve-author-input-gaps
            - submit-draft-for-human-review
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: source-authority-unverified
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - scope
        - title
        - state
        - entryCondition
        - prerequisites
        - orderedChecks
        - gaps
        - assumptions
        - validation
        - recommendation
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S149 synthetic document handoff runbook

Validate an offline synthetic fixture and call authorRunbook(input) in scripts/author.cjs.

Keep prerequisite and reviewer gaps visible and require final human review of every step.

Author a document only. Never run commands, schedule work, modify resources or send messages.
