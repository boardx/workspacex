---
name: customer-intelligence
version: 1.0.1
capability_id: WX-WORK-S021
metadata:
  work:
    stableId: S021
    evalSuiteId: S021
    domain: Sales
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S021-customer-intelligence.md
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
        subjectRef:
          type: string
          minLength: 1
          maxLength: 100
        topics:
          type: array
          items:
            type: string
            enum:
              - business-line
              - headquarters
              - operating-region
          minItems: 1
          maxItems: 3
        observations:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
                minLength: 1
                maxLength: 100
              subjectRef:
                type: string
                minLength: 1
                maxLength: 100
              topic:
                type: string
                enum:
                  - business-line
                  - headquarters
                  - operating-region
              statement:
                type: string
                minLength: 1
                maxLength: 200
              independentGroup:
                type: string
                minLength: 1
                maxLength: 100
              readLevel:
                type: string
                enum:
                  - full-text
                  - snippet-only
              publishedAt:
                anyOf:
                  - type: string
                    format: date
                  - type: "null"
              retrievedAt:
                type: string
                format: date
            required:
              - sourceId
              - subjectRef
              - topic
              - statement
              - independentGroup
              - readLevel
              - publishedAt
              - retrievedAt
            additionalProperties: false
          maxItems: 40
      required:
        - syntheticOnly
        - subjectRef
        - topics
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        summary:
          type: string
          minLength: 1
          maxLength: 180
        subjectRef:
          type: string
          minLength: 1
          maxLength: 100
        coverage:
          type: array
          items:
            type: object
            properties:
              topic:
                type: string
                enum:
                  - business-line
                  - headquarters
                  - operating-region
              status:
                type: string
                enum:
                  - fact-present
                  - conflicting
                  - no-full-text
              fact:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 200
                  - type: "null"
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    sourceId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    subjectRef:
                      type: string
                      minLength: 1
                      maxLength: 100
                    topic:
                      type: string
                      enum:
                        - business-line
                        - headquarters
                        - operating-region
                    statement:
                      type: string
                      minLength: 1
                      maxLength: 200
                    independentGroup:
                      type: string
                      minLength: 1
                      maxLength: 100
                    readLevel:
                      type: string
                      enum:
                        - full-text
                        - snippet-only
                    publishedAt:
                      anyOf:
                        - type: string
                          format: date
                        - type: "null"
                    retrievedAt:
                      type: string
                      format: date
                  required:
                    - sourceId
                    - subjectRef
                    - topic
                    - statement
                    - independentGroup
                    - readLevel
                    - publishedAt
                    - retrievedAt
                  additionalProperties: false
                maxItems: 40
              independentGroups:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 40
              excludedSnippetIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                maxItems: 40
            required:
              - topic
              - status
              - fact
              - evidence
              - independentGroups
              - excludedSnippetIds
            additionalProperties: false
          minItems: 1
          maxItems: 3
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-identity-and-observations-only
        validation:
          type: string
          const: checked-subject-scope-and-full-text-coverage
        riskFlags:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: human-source-review-required
        recommendation:
          type: string
          const: review-conflicts-and-uncovered-topics
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - subjectRef
        - coverage
        - assumptions
        - validation
        - riskFlags
        - recommendation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S021 synthetic company fact coverage

Validate synthetic records and call reviewCustomerFacts(input) in scripts/review.cjs.

Use only same-entity full-text observations for facts, preserve disagreements and collapse duplicate source groups.

Return a review draft. Do not independently research or contact real entities, or write to CRM.
