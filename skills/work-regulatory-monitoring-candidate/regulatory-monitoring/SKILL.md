---
name: regulatory-monitoring
version: 0.1.0
capability_id: WX-WORK-S108
metadata:
  work:
    stableId: S108
    evalSuiteId: S108
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S108-regulatory-monitoring.md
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
          const: compare-regulatory-notice-snapshots
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            topics:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 80
              minItems: 1
              maxItems: 20
          required:
            - projectId
            - jurisdiction
            - topics
          additionalProperties: false
        baseline:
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
            observedOn:
              type: string
              format: date
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            collectionComplete:
              type: boolean
            notices:
              type: array
              items:
                type: object
                properties:
                  noticeId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  topic:
                    type: string
                    minLength: 1
                    maxLength: 80
                  phase:
                    type: string
                    enum:
                      - draft
                      - final
                      - withdrawn
                      - unknown
                  statedEffectiveDate:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
                  textSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - noticeId
                  - topic
                  - phase
                  - statedEffectiveDate
                  - textSha256
                  - anchor
                additionalProperties: false
              maxItems: 50
          required:
            - source
            - observedOn
            - jurisdiction
            - collectionComplete
            - notices
          additionalProperties: false
        current:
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
            observedOn:
              type: string
              format: date
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            collectionComplete:
              type: boolean
            notices:
              type: array
              items:
                type: object
                properties:
                  noticeId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  topic:
                    type: string
                    minLength: 1
                    maxLength: 80
                  phase:
                    type: string
                    enum:
                      - draft
                      - final
                      - withdrawn
                      - unknown
                  statedEffectiveDate:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
                  textSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - noticeId
                  - topic
                  - phase
                  - statedEffectiveDate
                  - textSha256
                  - anchor
                additionalProperties: false
              maxItems: 50
          required:
            - source
            - observedOn
            - jurisdiction
            - collectionComplete
            - notices
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - baseline
        - current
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
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            topics:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 80
              minItems: 1
              maxItems: 20
          required:
            - projectId
            - jurisdiction
            - topics
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        evidence:
          type: object
          properties:
            baseline:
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
            current:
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
            - baseline
            - current
          additionalProperties: false
        changes:
          type: array
          items:
            type: object
            properties:
              noticeId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - added-to-snapshot
                  - absent-from-snapshot
                  - changed
                  - presence-unknown
              fields:
                type: array
                items:
                  type: string
                  enum:
                    - topic
                    - phase
                    - statedEffectiveDate
                    - textSha256
                maxItems: 4
              before:
                anyOf:
                  - type: object
                    properties:
                      noticeId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      topic:
                        type: string
                        minLength: 1
                        maxLength: 80
                      phase:
                        type: string
                        enum:
                          - draft
                          - final
                          - withdrawn
                          - unknown
                      statedEffectiveDate:
                        anyOf:
                          - type: string
                            format: date
                          - type: "null"
                      textSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - noticeId
                      - topic
                      - phase
                      - statedEffectiveDate
                      - textSha256
                      - anchor
                    additionalProperties: false
                  - type: "null"
              after:
                anyOf:
                  - type: object
                    properties:
                      noticeId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      topic:
                        type: string
                        minLength: 1
                        maxLength: 80
                      phase:
                        type: string
                        enum:
                          - draft
                          - final
                          - withdrawn
                          - unknown
                      statedEffectiveDate:
                        anyOf:
                          - type: string
                            format: date
                          - type: "null"
                      textSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - noticeId
                      - topic
                      - phase
                      - statedEffectiveDate
                      - textSha256
                      - anchor
                    additionalProperties: false
                  - type: "null"
            required:
              - noticeId
              - status
              - fields
              - before
              - after
            additionalProperties: false
          maxItems: 100
        unchangedCount:
          type: integer
          minimum: 0
          maximum: 50
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: synthetic-snapshot-diff-only
            - type: string
              const: snapshot-absence-does-not-establish-legal-status
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-snapshots
              - verify-collection-coverage
              - review-observed-changes
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            completeCollections:
              type: boolean
          required:
            - overlayMatches
            - completeCollections
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - incomplete-collection
              - stated-effective-date-unknown
          maxItems: 3
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - changes
        - unchangedCount
        - assumptions
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S108 synthetic regulatory notice snapshot comparison

Call compare(input) in scripts/compare.cjs with two fixed synthetic snapshots from the explicitly selected jurisdiction.

Track exact notice identifiers, anchors and changed fields. Treat absent rows in incomplete snapshots as unknown.

An absence is only an observation about the supplied snapshot. Preserve human review and do not schedule, monitor live services, or claim legal status.
