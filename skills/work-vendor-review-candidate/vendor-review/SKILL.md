---
name: vendor-review
version: 0.1.0
capability_id: WX-WORK-S146
metadata:
  work:
    stableId: S146
    evalSuiteId: S146
    domain: Operations & Project
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S146-vendor-review.md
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
            evaluationId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: compare-declared-vendor-evidence
          required:
            - projectId
            - evaluationId
            - intent
          additionalProperties: false
        asOf:
          type: string
          pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
        criteria:
          type: array
          items:
            type: object
            properties:
              criterionId:
                type: string
                minLength: 1
                maxLength: 100
              required:
                type: boolean
              maxAgeDays:
                type: integer
                minimum: 0
                maximum: 365
              rule:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: affirmative
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: at-most
                      threshold:
                        type: integer
                        minimum: 0
                        maximum: 1000000
                      unit:
                        type: string
                        enum:
                          - calendar-days
                          - hours
                          - document-count
                    required:
                      - kind
                      - threshold
                      - unit
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: at-least
                      threshold:
                        type: integer
                        minimum: 0
                        maximum: 1000000
                      unit:
                        type: string
                        enum:
                          - calendar-days
                          - hours
                          - document-count
                    required:
                      - kind
                      - threshold
                      - unit
                    additionalProperties: false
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
            required:
              - criterionId
              - required
              - maxAgeDays
              - rule
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 20
        vendors:
          type: array
          items:
            type: object
            properties:
              vendorRef:
                type: string
                minLength: 1
                maxLength: 100
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              observations:
                type: array
                items:
                  type: object
                  properties:
                    observationId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    criterionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    observedOn:
                      anyOf:
                        - type: string
                          pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                        - type: "null"
                    reading:
                      anyOf:
                        - anyOf:
                            - type: object
                              properties:
                                kind:
                                  type: string
                                  const: statement
                                value:
                                  type: boolean
                              required:
                                - kind
                                - value
                              additionalProperties: false
                            - type: object
                              properties:
                                kind:
                                  type: string
                                  const: quantity
                                value:
                                  type: integer
                                  minimum: 0
                                  maximum: 1000000
                                unit:
                                  type: string
                                  enum:
                                    - calendar-days
                                    - hours
                                    - document-count
                              required:
                                - kind
                                - value
                                - unit
                              additionalProperties: false
                        - type: "null"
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
                  required:
                    - observationId
                    - criterionId
                    - observedOn
                    - reading
                    - source
                  additionalProperties: false
                maxItems: 90
            required:
              - vendorRef
              - ownerRef
              - observations
            additionalProperties: false
          minItems: 2
          maxItems: 10
      required:
        - syntheticOnly
        - scope
        - asOf
        - criteria
        - vendors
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
            evaluationId:
              type: string
              minLength: 1
              maxLength: 100
            intent:
              type: string
              const: compare-declared-vendor-evidence
          required:
            - projectId
            - evaluationId
            - intent
          additionalProperties: false
        asOf:
          type: string
          pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
        criteria:
          type: array
          items:
            type: object
            properties:
              criterionId:
                type: string
                minLength: 1
                maxLength: 100
              required:
                type: boolean
              maxAgeDays:
                type: integer
                minimum: 0
                maximum: 365
              rule:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: affirmative
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: at-most
                      threshold:
                        type: integer
                        minimum: 0
                        maximum: 1000000
                      unit:
                        type: string
                        enum:
                          - calendar-days
                          - hours
                          - document-count
                    required:
                      - kind
                      - threshold
                      - unit
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        type: string
                        const: at-least
                      threshold:
                        type: integer
                        minimum: 0
                        maximum: 1000000
                      unit:
                        type: string
                        enum:
                          - calendar-days
                          - hours
                          - document-count
                    required:
                      - kind
                      - threshold
                      - unit
                    additionalProperties: false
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
            required:
              - criterionId
              - required
              - maxAgeDays
              - rule
              - source
            additionalProperties: false
          minItems: 1
          maxItems: 20
        vendors:
          type: array
          items:
            type: object
            properties:
              vendorRef:
                type: string
                minLength: 1
                maxLength: 100
              ownerRef:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 100
                  - type: "null"
              readiness:
                type: string
                enum:
                  - ready-for-human-review
                  - required-gaps-or-discrepancies
              assessments:
                type: array
                items:
                  type: object
                  properties:
                    criterionId:
                      type: string
                      minLength: 1
                      maxLength: 100
                    finding:
                      type: string
                      enum:
                        - met
                        - not-met
                        - conflicting-evidence
                        - insufficient-evidence
                    observations:
                      type: array
                      items:
                        type: object
                        properties:
                          observationId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          criterionId:
                            type: string
                            minLength: 1
                            maxLength: 100
                          observedOn:
                            anyOf:
                              - type: string
                                pattern: ^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$
                              - type: "null"
                          reading:
                            anyOf:
                              - anyOf:
                                  - type: object
                                    properties:
                                      kind:
                                        type: string
                                        const: statement
                                      value:
                                        type: boolean
                                    required:
                                      - kind
                                      - value
                                    additionalProperties: false
                                  - type: object
                                    properties:
                                      kind:
                                        type: string
                                        const: quantity
                                      value:
                                        type: integer
                                        minimum: 0
                                        maximum: 1000000
                                      unit:
                                        type: string
                                        enum:
                                          - calendar-days
                                          - hours
                                          - document-count
                                    required:
                                      - kind
                                      - value
                                      - unit
                                    additionalProperties: false
                              - type: "null"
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
                          disposition:
                            type: string
                            enum:
                              - assessed
                              - stale
                              - missing-date-or-value
                              - incompatible-reading
                        required:
                          - observationId
                          - criterionId
                          - observedOn
                          - reading
                          - source
                          - disposition
                        additionalProperties: false
                      maxItems: 90
                  required:
                    - criterionId
                    - finding
                    - observations
                  additionalProperties: false
                minItems: 1
                maxItems: 20
            required:
              - vendorRef
              - ownerRef
              - readiness
              - assessments
            additionalProperties: false
          minItems: 2
          maxItems: 10
        recommendation:
          type: string
          const: review-requirements-and-evidence
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-criteria-and-observations
        validation:
          type: string
          const: checked-reading-type-unit-and-freshness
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
        - asOf
        - criteria
        - vendors
        - recommendation
        - assumptions
        - validation
        - riskFlags
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S146 synthetic vendor evidence comparison

Validate the bounded synthetic fixture and call compareVendorEvidence(input) in scripts/compare.cjs.

Compare per-criterion declared evidence. Surface missing, stale, inconsistent and conflicting readings.

Return a review draft without vendor selection, procurement state changes or communications.
