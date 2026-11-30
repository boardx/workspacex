---
name: escalation-routing
version: 0.1.0
capability_id: WX-WORK-S117
metadata:
  work:
    stableId: S117
    evalSuiteId: S117
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S117-escalation-routing.md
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
          const: draft-matter-escalation-route
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            matterId:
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
            - matterId
            - jurisdiction
          additionalProperties: false
        classification:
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
            matterId:
              type: string
              minLength: 1
              maxLength: 80
            lane:
              anyOf:
                - type: string
                  enum:
                    - contract-review
                    - nda-review
                    - vendor-review
                    - general-matter
                - type: "null"
            severity:
              anyOf:
                - type: string
                  enum:
                    - routine
                    - elevated
                    - urgent
                - type: "null"
            anchor:
              type: string
              minLength: 1
              maxLength: 80
          required:
            - source
            - matterId
            - lane
            - severity
            - anchor
          additionalProperties: false
        routeTable:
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
            rules:
              type: array
              items:
                type: object
                properties:
                  ruleId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  lane:
                    type: string
                    enum:
                      - contract-review
                      - nda-review
                      - vendor-review
                      - general-matter
                  severity:
                    type: string
                    enum:
                      - routine
                      - elevated
                      - urgent
                  queueRef:
                    type: string
                    minLength: 1
                    maxLength: 80
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                  enabled:
                    type: boolean
                required:
                  - ruleId
                  - lane
                  - severity
                  - queueRef
                  - anchor
                  - enabled
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - jurisdiction
            - rules
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - classification
        - routeTable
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
            matterId:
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
            - matterId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - proposed-for-human-review
            - needs-information
            - blocked-overlay
        evidence:
          type: object
          properties:
            classification:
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
            routeTable:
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
            - classification
            - routeTable
          additionalProperties: false
        classificationAnchor:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 80
            - type: "null"
        route:
          type: object
          properties:
            status:
              type: string
              enum:
                - candidate-found
                - classification-unknown
                - no-match
                - disabled
                - ambiguous
                - blocked-overlay
            queueRef:
              anyOf:
                - type: string
                  minLength: 1
                  maxLength: 80
                - type: "null"
            matchingRuleIds:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 80
              maxItems: 40
            selectedRuleAnchor:
              anyOf:
                - type: string
                  minLength: 1
                  maxLength: 80
                - type: "null"
          required:
            - status
            - queueRef
            - matchingRuleIds
            - selectedRuleAnchor
          additionalProperties: false
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-classification-and-route-table-only
        unknowns:
          type: array
          items:
            type: string
            enum:
              - lane
              - severity
              - routing-rule
              - jurisdiction-overlay
          maxItems: 4
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-table
              - confirm-classification
              - resolve-route-rule
              - review-proposed-route
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            routeUniqueAndEnabled:
              type: boolean
          required:
            - overlayMatches
            - routeUniqueAndEnabled
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - classificationAnchor
        - route
        - assumptions
        - unknowns
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S117 synthetic escalation routing proposal

Call proposeRoute(input) in scripts/route.cjs with an explicit synthetic classification and a fixed jurisdiction routing table.

Propose only one exact enabled match. Missing classifications, disabled rules and multiple matches remain unresolved.

Produce a review-only suggestion. Do not notify a queue, assign an owner, or execute an escalation.
