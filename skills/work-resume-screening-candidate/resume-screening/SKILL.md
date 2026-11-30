---
name: resume-screening
version: 0.1.0
capability_id: WX-WORK-S129
metadata:
  work:
    stableId: S129
    evalSuiteId: S129
    domain: People & HR
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S129-resume-screening.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: human-resources/skills/recruiting-pipeline/SKILL.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: tuanductran/hr-skills
        path: skills/hr-ai-governance/examples/governing-an-ai-resume-screening-tool-rollout.md
        commit: 8b379bdc8c1c896651b9bf2e67b69a14f307fb65
        license: MIT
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
        packetId:
          type: string
          minLength: 1
          maxLength: 100
        expected:
          type: array
          items:
            type: object
            properties:
              material:
                type: string
                enum:
                  - review-instructions
                  - handoff-procedure
                  - reviewer-checklist
              source:
                type: object
                properties:
                  documentId:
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
                required:
                  - documentId
                  - versionId
                  - sha256
                additionalProperties: false
              required:
                type: boolean
            required:
              - material
              - source
              - required
            additionalProperties: false
          minItems: 1
          maxItems: 3
        inspections:
          type: array
          items:
            type: object
            properties:
              packetId:
                type: string
                minLength: 1
                maxLength: 100
              material:
                type: string
                enum:
                  - review-instructions
                  - handoff-procedure
                  - reviewer-checklist
              source:
                type: object
                properties:
                  documentId:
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
                required:
                  - documentId
                  - versionId
                  - sha256
                additionalProperties: false
              inspection:
                type: string
                enum:
                  - readable
                  - unreadable
            required:
              - packetId
              - material
              - source
              - inspection
            additionalProperties: false
          maxItems: 20
      required:
        - syntheticOnly
        - packetId
        - expected
        - inspections
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        packetId:
          type: string
          minLength: 1
          maxLength: 100
        materials:
          type: array
          items:
            type: object
            properties:
              material:
                type: string
                enum:
                  - review-instructions
                  - handoff-procedure
                  - reviewer-checklist
              source:
                type: object
                properties:
                  documentId:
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
                required:
                  - documentId
                  - versionId
                  - sha256
                additionalProperties: false
              required:
                type: boolean
              status:
                type: string
                enum:
                  - readable
                  - unreadable
                  - conflicting
                  - unavailable
                  - source-mismatch
              observations:
                type: array
                items:
                  type: object
                  properties:
                    packetId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    material:
                      type: string
                      enum:
                        - review-instructions
                        - handoff-procedure
                        - reviewer-checklist
                    source:
                      type: object
                      properties:
                        documentId:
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
                      required:
                        - documentId
                        - versionId
                        - sha256
                      additionalProperties: false
                    inspection:
                      type: string
                      enum:
                        - readable
                        - unreadable
                  required:
                    - packetId
                    - material
                    - source
                    - inspection
                  additionalProperties: false
                maxItems: 20
            required:
              - material
              - source
              - required
              - status
              - observations
            additionalProperties: false
          minItems: 1
          maxItems: 3
        status:
          type: string
          enum:
            - ready-for-process-review
            - process-review-held
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-workflow-document-metadata-only
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: manual-process-review-required
            - type: string
              const: no-candidate-assessment
        validation:
          type: string
          const: matched-versioned-process-document-metadata
        recommendation:
          type: string
          const: review-generic-workflow-materials
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - packetId
        - materials
        - status
        - assumptions
        - riskFlags
        - validation
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S129 synthetic screening workflow packet check

Validate synthetic fixtures and call checkScreeningWorkflowPacket(input) in scripts/review.cjs.

Verify that generic workflow materials match the expected coordinates and can be inspected.

Use generic process records only. Do not accept resumes, rank people or recommend decisions.
