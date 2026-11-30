---
name: offer-drafting
version: 0.1.0
capability_id: WX-WORK-S132
metadata:
  work:
    stableId: S132
    evalSuiteId: S132
    domain: People & HR
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S132-offer-drafting.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: small-business/skills/job-post-builder/reference/offer-letter-template.md
        commit: 5e504ae11498f2b8daa30d86b7dab97b2ecd8092
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: tuanductran/hr-skills
        path: skills/hr-offer-management/SKILL.md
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
        expectedTemplate:
          type: object
          properties:
            id:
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
            - id
            - versionId
            - sha256
          additionalProperties: false
        inspectedTemplate:
          type: object
          properties:
            id:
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
            - id
            - versionId
            - sha256
          additionalProperties: false
        requiredSlots:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                enum:
                  - document-reference
                  - review-routing-label
                  - revision-label
              section:
                type: string
                enum:
                  - header
                  - review-routing
                  - footer
            required:
              - slot
              - section
            additionalProperties: false
          minItems: 1
          maxItems: 3
        observedBlankSlots:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                enum:
                  - document-reference
                  - review-routing-label
                  - revision-label
              section:
                type: string
                enum:
                  - header
                  - review-routing
                  - footer
            required:
              - slot
              - section
            additionalProperties: false
          maxItems: 20
      required:
        - syntheticOnly
        - expectedTemplate
        - inspectedTemplate
        - requiredSlots
        - observedBlankSlots
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        expectedTemplate:
          type: object
          properties:
            id:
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
            - id
            - versionId
            - sha256
          additionalProperties: false
        inspectedTemplate:
          type: object
          properties:
            id:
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
            - id
            - versionId
            - sha256
          additionalProperties: false
        status:
          type: string
          enum:
            - review-ready
            - repair-needed
            - template-coordinate-mismatch
        slots:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                enum:
                  - document-reference
                  - review-routing-label
                  - revision-label
              section:
                type: string
                enum:
                  - header
                  - review-routing
                  - footer
              status:
                type: string
                enum:
                  - exact-blank-slot
                  - missing
                  - wrong-section
                  - repeated
                  - unverified
              observedSections:
                type: array
                items:
                  type: string
                  enum:
                    - header
                    - review-routing
                    - footer
                maxItems: 20
            required:
              - slot
              - section
              - status
              - observedSections
            additionalProperties: false
          minItems: 1
          maxItems: 3
        unexpectedSlots:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                enum:
                  - document-reference
                  - review-routing-label
                  - revision-label
              section:
                type: string
                enum:
                  - header
                  - review-routing
                  - footer
            required:
              - slot
              - section
            additionalProperties: false
          maxItems: 20
        validation:
          type: string
          const: checked-template-edition-and-blank-slot-placement
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-empty-document-only
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: human-template-review-required
        recommendation:
          type: string
          const: review-blank-template-structure
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - expectedTemplate
        - inspectedTemplate
        - status
        - slots
        - unexpectedSlots
        - validation
        - assumptions
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S132 synthetic blank offer template review

Validate synthetic fixtures and call reviewTemplateSlots(input) in scripts/review.cjs.

Check version and declared blank slots by section.

Keep slots blank. Do not generate offers or offer terms, assess people, or send communications.
