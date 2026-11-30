---
name: privacy-impact-assessment
version: 0.1.0
capability_id: WX-WORK-S124
metadata:
  work:
    stableId: S124
    evalSuiteId: S124
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S124-privacy-impact-assessment.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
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
        intent:
          type: string
          const: check-purpose-to-field-scope
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            assessmentId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - assessmentId
            - jurisdiction
          additionalProperties: false
        inventory:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            assessmentId:
              type: string
              minLength: 1
              maxLength: 80
            fields:
              type: array
              items:
                type: object
                properties:
                  entryId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  fieldRef:
                    type: string
                    minLength: 1
                    maxLength: 80
                  category:
                    type: string
                    minLength: 1
                    maxLength: 80
                  purposeId:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 80
                      - type: "null"
                  necessity:
                    type: string
                    enum:
                      - required
                      - optional
                      - unverified
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - entryId
                  - fieldRef
                  - category
                  - purposeId
                  - necessity
                  - anchor
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - assessmentId
            - fields
          additionalProperties: false
        checklist:
          type: object
          properties:
            source:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            purposes:
              type: array
              items:
                type: object
                properties:
                  purposeId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  permittedCategories:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 80
                    maxItems: 20
                  allowOptional:
                    type: boolean
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - purposeId
                  - permittedCategories
                  - allowOptional
                  - anchor
                additionalProperties: false
              maxItems: 20
          required:
            - source
            - jurisdiction
            - purposes
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - inventory
        - checklist
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            assessmentId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
          required:
            - projectId
            - assessmentId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        evidence:
          type: object
          properties:
            inventory:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
            checklist:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 80
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
              required:
                - versionId
                - sha256
              additionalProperties: false
          required:
            - inventory
            - checklist
          additionalProperties: false
        matrix:
          type: array
          items:
            type: object
            properties:
              field:
                type: object
                properties:
                  entryId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  fieldRef:
                    type: string
                    minLength: 1
                    maxLength: 80
                  category:
                    type: string
                    minLength: 1
                    maxLength: 80
                  purposeId:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 80
                      - type: "null"
                  necessity:
                    type: string
                    enum:
                      - required
                      - optional
                      - unverified
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - entryId
                  - fieldRef
                  - category
                  - purposeId
                  - necessity
                  - anchor
                additionalProperties: false
              status:
                type: string
                enum:
                  - within-supplied-scope
                  - purpose-unverified
                  - unknown-purpose
                  - outside-supplied-scope
                  - necessity-unverified
                  - optional-outside-supplied-scope
              purposeAnchor:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: "null"
            required:
              - field
              - status
              - purposeAnchor
            additionalProperties: false
          maxItems: 40
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: synthetic-field-metadata-only
            - type: string
              const: supplied-purpose-checklist-only
        unknownFieldIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 40
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-checklist
              - confirm-purpose-and-necessity
              - review-fields-outside-scope
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allFieldsEvaluable:
              type: boolean
          required:
            - overlayMatches
            - allFieldsEvaluable
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - matrix
        - assumptions
        - unknownFieldIds
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S124 synthetic privacy-purpose evidence comparison

Call compare(input) in scripts/compare.cjs with symbolic field metadata and a fixed purpose checklist.

Keep unknown purpose and uncertain necessity distinct from a field outside the declared scope.

Return a review-only matrix. Do not perform processing, grant access, or certify compliance.
