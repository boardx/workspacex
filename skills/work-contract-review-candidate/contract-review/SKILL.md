---
name: contract-review
version: 0.1.0
capability_id: WX-WORK-S103
metadata:
  work:
    stableId: S103
    evalSuiteId: S103
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S103-contract-review.md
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
          const: compare-contract-playbook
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
                - US
                - CN
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        contract:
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
            clauses:
              type: array
              items:
                type: object
                properties:
                  topic:
                    type: string
                    minLength: 1
                    maxLength: 80
                  blockId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  text:
                    type: string
                    minLength: 1
                    maxLength: 1500
                required:
                  - topic
                  - blockId
                  - text
                additionalProperties: false
              maxItems: 40
          required:
            - source
            - clauses
          additionalProperties: false
        playbook:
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
                - US
                - CN
            criteria:
              type: array
              items:
                type: object
                properties:
                  criterionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  topic:
                    type: string
                    minLength: 1
                    maxLength: 80
                  expectedExactText:
                    type: string
                    minLength: 1
                    maxLength: 1500
                  priority:
                    type: string
                    enum:
                      - required
                      - optional
                required:
                  - criterionId
                  - topic
                  - expectedExactText
                  - priority
                additionalProperties: false
              minItems: 1
              maxItems: 20
          required:
            - source
            - jurisdiction
            - criteria
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - contract
        - playbook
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
                - US
                - CN
          required:
            - projectId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-review
            - blocked-overlay
        issueMatrix:
          type: array
          items:
            type: object
            properties:
              criterionId:
                type: string
                minLength: 1
                maxLength: 80
              topic:
                type: string
                minLength: 1
                maxLength: 80
              priority:
                type: string
                enum:
                  - required
                  - optional
              status:
                type: string
                enum:
                  - exact-match
                  - deviation
                  - missing
                  - conflicting
                  - overlay-mismatch
              anchors:
                type: array
                items:
                  type: object
                  properties:
                    blockId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    text:
                      type: string
                      minLength: 1
                      maxLength: 1500
                  required:
                    - blockId
                    - text
                  additionalProperties: false
                maxItems: 40
            required:
              - criterionId
              - topic
              - priority
              - status
              - anchors
            additionalProperties: false
          minItems: 1
          maxItems: 20
        evidence:
          type: object
          properties:
            contract:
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
            playbook:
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
            - contract
            - playbook
          additionalProperties: false
        unknowns:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 20
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-exact-playbook-comparison
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-playbook
              - provide-missing-clauses
              - review-deviations
              - resolve-conflicting-clauses
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allRequiredExact:
              type: boolean
          required:
            - overlayMatches
            - allRequiredExact
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - missing-clause
              - exact-text-deviation
              - conflicting-clause
          maxItems: 4
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - issueMatrix
        - evidence
        - unknowns
        - assumptions
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S103 synthetic contract playbook comparison

Call compare(input) in scripts/compare.cjs with synthetic source clauses and an explicitly selected jurisdiction playbook.

Preserve exact clause anchors and mark missing, deviating or conflicting text without making legal conclusions.

When the jurisdiction overlay does not match, block the comparison and wait for a matching playbook. Keep every result pending human review.
