---
name: evidence-review
version: 1.0.1
capability_id: WX-WORK-S171
metadata:
  work:
    stableId: S171
    evalSuiteId: S171
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S171-evidence-review.md
        commit: cc982b5d4edec83a0e8209a6eda9fd1a874eff5c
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
        claims:
          type: array
          items:
            type: object
            properties:
              claimId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              metric:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              scope:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              period:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              unit:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              value:
                type: integer
                minimum: -9007199254740991
                maximum: 9007199254740991
            required:
              - claimId
              - metric
              - scope
              - period
              - unit
              - value
            additionalProperties: false
          minItems: 1
          maxItems: 8
        observations:
          type: array
          items:
            type: object
            properties:
              evidenceId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              claimId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              quote:
                type: string
                minLength: 1
                maxLength: 2000
              source:
                type: object
                properties:
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 160
                  contentHash:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: object
                    properties:
                      kind:
                        type: string
                        const: utf8-byte-range
                      start:
                        type: integer
                        minimum: 0
                      end:
                        type: integer
                        exclusiveMinimum: 0
                    required:
                      - kind
                      - start
                      - end
                    additionalProperties: false
                required:
                  - versionId
                  - contentHash
                  - anchor
                additionalProperties: false
            required:
              - evidenceId
              - claimId
              - quote
              - source
            additionalProperties: false
          maxItems: 16
      required:
        - syntheticOnly
        - claims
        - observations
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        scope:
          type: string
          const: synthetic-descriptive-comparison
        appraisal:
          type: string
          const: pending-independent-review
        claims:
          type: array
          items:
            type: object
            properties:
              claimId:
                type: string
                pattern: ^[a-zA-Z0-9_-]{1,80}$
              links:
                type: array
                items:
                  type: object
                  properties:
                    evidenceId:
                      type: string
                      pattern: ^[a-zA-Z0-9_-]{1,80}$
                    quote:
                      type: string
                      minLength: 1
                      maxLength: 2000
                    source:
                      type: object
                      properties:
                        versionId:
                          type: string
                          minLength: 1
                          maxLength: 160
                        contentHash:
                          type: string
                          pattern: ^[a-f0-9]{64}$
                        anchor:
                          type: object
                          properties:
                            kind:
                              type: string
                              const: utf8-byte-range
                            start:
                              type: integer
                              minimum: 0
                            end:
                              type: integer
                              exclusiveMinimum: 0
                          required:
                            - kind
                            - start
                            - end
                          additionalProperties: false
                      required:
                        - versionId
                        - contentHash
                        - anchor
                      additionalProperties: false
                    relation:
                      type: string
                      enum:
                        - supports
                        - contradicts
                        - irrelevant
                  required:
                    - evidenceId
                    - quote
                    - source
                    - relation
                  additionalProperties: false
              certainty:
                type: string
                const: insufficient
              allowedAssertion:
                type: string
                const: omit
            required:
              - claimId
              - links
              - certainty
              - allowedAssertion
            additionalProperties: false
      required:
        - scope
        - appraisal
        - claims
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S171 synthetic descriptive comparison candidate

Validate structured synthetic input and call review(request) from scripts/review.cjs.

Only compare synthetic metric records with the same metric, scope, period and unit. A differing numeric value contradicts the test claim.

The caller must verify each verbatim locator through the authorized source reader before queuing. Input digests and labels grant no authorization.

All claims remain insufficient with wording omit until independent source appraisal. Do not present synthetic comparison as an independent or formal S171 review.
