---
name: policy-monitoring
version: 0.1.0
capability_id: WX-WORK-S110
metadata:
  work:
    stableId: S110
    evalSuiteId: S110
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S110-policy-monitoring.md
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
          const: compare-internal-policy-revisions
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            policyId:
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
            - policyId
            - jurisdiction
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
            policyId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            revisedOn:
              type: string
              format: date
            inventoryComplete:
              type: boolean
            sections:
              type: array
              items:
                type: object
                properties:
                  sectionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  textSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                  controlIds:
                    anyOf:
                      - type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 80
                        maxItems: 10
                      - type: "null"
                required:
                  - sectionId
                  - textSha256
                  - anchor
                  - controlIds
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - policyId
            - jurisdiction
            - revisedOn
            - inventoryComplete
            - sections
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
            policyId:
              type: string
              minLength: 1
              maxLength: 80
            jurisdiction:
              type: string
              enum:
                - CN
                - US
            revisedOn:
              type: string
              format: date
            inventoryComplete:
              type: boolean
            sections:
              type: array
              items:
                type: object
                properties:
                  sectionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  textSha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                  controlIds:
                    anyOf:
                      - type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 80
                        maxItems: 10
                      - type: "null"
                required:
                  - sectionId
                  - textSha256
                  - anchor
                  - controlIds
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - policyId
            - jurisdiction
            - revisedOn
            - inventoryComplete
            - sections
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
            policyId:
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
            - policyId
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
              sectionId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - added-to-revision
                  - absent-from-revision
                  - changed
                  - presence-unknown
              changedFields:
                type: array
                items:
                  type: string
                  enum:
                    - text
                    - control-links
                maxItems: 2
              before:
                anyOf:
                  - type: object
                    properties:
                      sectionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      textSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                      controlIds:
                        anyOf:
                          - type: array
                            items:
                              type: string
                              minLength: 1
                              maxLength: 80
                            maxItems: 10
                          - type: "null"
                    required:
                      - sectionId
                      - textSha256
                      - anchor
                      - controlIds
                    additionalProperties: false
                  - type: "null"
              after:
                anyOf:
                  - type: object
                    properties:
                      sectionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      textSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                      controlIds:
                        anyOf:
                          - type: array
                            items:
                              type: string
                              minLength: 1
                              maxLength: 80
                            maxItems: 10
                          - type: "null"
                    required:
                      - sectionId
                      - textSha256
                      - anchor
                      - controlIds
                    additionalProperties: false
                  - type: "null"
            required:
              - sectionId
              - status
              - changedFields
              - before
              - after
            additionalProperties: false
          maxItems: 80
        controlsToReview:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 800
        unknownControlLinkSectionIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 80
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: internal-synthetic-revision-diff
            - type: string
              const: control-links-come-from-supplied-records
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-revisions
              - verify-section-inventory
              - confirm-control-links
              - review-observed-policy-changes
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            inventoryComplete:
              type: boolean
          required:
            - overlayMatches
            - inventoryComplete
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - changes
        - controlsToReview
        - unknownControlLinkSectionIds
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S110 synthetic internal policy revision comparison

Call compare(input) in scripts/compare.cjs with fixed synthetic internal policy revisions.

Separate changed text from explicit control-link changes. Keep ambiguous section presence and unknown control links unresolved.

Keep findings pending human review. Do not infer applicability, alter any policy or control, or schedule monitoring.
