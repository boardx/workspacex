---
name: due-diligence
version: 0.1.0
capability_id: WX-WORK-S121
metadata:
  work:
    stableId: S121
    evalSuiteId: S121
    domain: Legal & Compliance
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S121-due-diligence.md
        commit: f10f2299e990ac9c4464a8534542cb67a8873a51
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/claude-for-legal
        path: corporate-legal/skills/diligence-issue-extraction/SKILL.md
        commit: 4a6c651889c97cc9140580363c73e0eb17379c2b
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: evolsb/claude-legal-skill
        path: skill.md
        commit: bca0d2e9d5ec81298ddfbfde78fa4f38fb4589b0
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
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        packetId:
          type: string
          minLength: 1
          maxLength: 100
        registerSource:
          type: object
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
          required:
            - sourceId
            - versionId
            - sha256
          additionalProperties: false
        items:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              area:
                type: string
                enum:
                  - corporate-records
                  - commercial-records
                  - operations-records
              expectedSource:
                type: object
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
                required:
                  - sourceId
                  - versionId
                  - sha256
                additionalProperties: false
              requiredAnchors:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
                minItems: 1
                maxItems: 12
            required:
              - itemId
              - area
              - expectedSource
              - requiredAnchors
            additionalProperties: false
          minItems: 1
          maxItems: 30
        observations:
          type: array
          items:
            type: object
            properties:
              observationId:
                type: string
                minLength: 1
                maxLength: 100
              itemId:
                type: string
                minLength: 1
                maxLength: 100
              projectId:
                type: string
                minLength: 1
                maxLength: 100
              packetId:
                type: string
                minLength: 1
                maxLength: 100
              source:
                type: object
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
                required:
                  - sourceId
                  - versionId
                  - sha256
                additionalProperties: false
              anchor:
                type: string
                minLength: 1
                maxLength: 100
              status:
                type: string
                enum:
                  - reviewable
                  - unreadable
            required:
              - observationId
              - itemId
              - projectId
              - packetId
              - source
              - anchor
              - status
            additionalProperties: false
          maxItems: 300
      required:
        - syntheticOnly
        - projectId
        - packetId
        - registerSource
        - items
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
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        packetId:
          type: string
          minLength: 1
          maxLength: 100
        registerSource:
          type: object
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
          required:
            - sourceId
            - versionId
            - sha256
          additionalProperties: false
        areas:
          type: array
          items:
            type: object
            properties:
              area:
                type: string
                enum:
                  - corporate-records
                  - commercial-records
                  - operations-records
              reviewableItems:
                type: integer
                minimum: 0
              registeredItems:
                type: integer
                exclusiveMinimum: 0
              items:
                type: array
                items:
                  type: object
                  properties:
                    itemId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    area:
                      type: string
                      enum:
                        - corporate-records
                        - commercial-records
                        - operations-records
                    expectedSource:
                      type: object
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
                      required:
                        - sourceId
                        - versionId
                        - sha256
                      additionalProperties: false
                    requiredAnchors:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                      minItems: 1
                      maxItems: 12
                    status:
                      type: string
                      enum:
                        - anchors-reviewable
                        - coverage-incomplete
                    anchors:
                      type: array
                      items:
                        type: object
                        properties:
                          anchor:
                            type: string
                            minLength: 1
                            maxLength: 100
                          status:
                            type: string
                            enum:
                              - missing
                              - unreadable
                              - conflicting
                              - reviewable
                          observations:
                            type: array
                            items:
                              type: object
                              properties:
                                observationId:
                                  type: string
                                  minLength: 1
                                  maxLength: 100
                                itemId:
                                  type: string
                                  minLength: 1
                                  maxLength: 100
                                projectId:
                                  type: string
                                  minLength: 1
                                  maxLength: 100
                                packetId:
                                  type: string
                                  minLength: 1
                                  maxLength: 100
                                source:
                                  type: object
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
                                  required:
                                    - sourceId
                                    - versionId
                                    - sha256
                                  additionalProperties: false
                                anchor:
                                  type: string
                                  minLength: 1
                                  maxLength: 100
                                status:
                                  type: string
                                  enum:
                                    - reviewable
                                    - unreadable
                              required:
                                - observationId
                                - itemId
                                - projectId
                                - packetId
                                - source
                                - anchor
                                - status
                              additionalProperties: false
                            maxItems: 300
                        required:
                          - anchor
                          - status
                          - observations
                        additionalProperties: false
                      minItems: 1
                      maxItems: 12
                    obsoleteObservationIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                      maxItems: 300
                    unregisteredObservationIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                      maxItems: 300
                  required:
                    - itemId
                    - area
                    - expectedSource
                    - requiredAnchors
                    - status
                    - anchors
                    - obsoleteObservationIds
                    - unregisteredObservationIds
                  additionalProperties: false
                minItems: 1
                maxItems: 30
            required:
              - area
              - reviewableItems
              - registeredItems
              - items
            additionalProperties: false
          minItems: 1
          maxItems: 3
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: fixture-observations-are-unverified
        riskFlags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: document-coverage-only
            - type: string
              const: substantive-review-outstanding
        recommendation:
          type: string
          const: obtain-missing-anchors-and-review-underlying-material
        validation:
          type: string
          const: checked-packet-source-and-anchor-coverage
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - summary
        - projectId
        - packetId
        - registerSource
        - areas
        - assumptions
        - riskFlags
        - recommendation
        - validation
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S121 synthetic diligence packet coverage

Validate synthetic fixtures and call reviewDiligencePacket(input) in scripts/review.cjs.

Classify exact documentary coverage by registered review area.

Return a review worksheet. Do not determine legal merit, investment suitability or transaction approval.
