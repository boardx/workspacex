---
name: legal-research
version: 0.1.0
capability_id: WX-WORK-S107
metadata:
  work:
    stableId: S107
    evalSuiteId: S107
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S107-legal-research.md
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
          const: check-closed-corpus-research-evidence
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
            asOf:
              type: string
              format: date
          required:
            - projectId
            - jurisdiction
            - asOf
          additionalProperties: false
        researchPlan:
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
            issues:
              type: array
              items:
                type: object
                properties:
                  issueId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  requiredKinds:
                    type: array
                    items:
                      type: string
                      enum:
                        - rule-record
                        - decision-record
                        - commentary
                    minItems: 1
                    maxItems: 3
                required:
                  - issueId
                  - requiredKinds
                additionalProperties: false
              minItems: 1
              maxItems: 15
          required:
            - source
            - jurisdiction
            - issues
          additionalProperties: false
        corpus:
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
            records:
              type: array
              items:
                type: object
                properties:
                  issueId:
                    type: string
                    minLength: 1
                    maxLength: 80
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
                  kind:
                    type: string
                    enum:
                      - rule-record
                      - decision-record
                      - commentary
                  position:
                    type: string
                    enum:
                      - supports
                      - opposes
                      - context
                  anchor:
                    type: object
                    properties:
                      blockId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      quote:
                        type: string
                        minLength: 1
                        maxLength: 1000
                    required:
                      - blockId
                      - quote
                    additionalProperties: false
                  effectiveFrom:
                    type: string
                    format: date
                  effectiveUntil:
                    anyOf:
                      - type: string
                        format: date
                      - type: "null"
                required:
                  - issueId
                  - source
                  - jurisdiction
                  - kind
                  - position
                  - anchor
                  - effectiveFrom
                  - effectiveUntil
                additionalProperties: false
              maxItems: 60
          required:
            - source
            - records
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - researchPlan
        - corpus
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
            asOf:
              type: string
              format: date
          required:
            - projectId
            - jurisdiction
            - asOf
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        evidence:
          type: object
          properties:
            researchPlan:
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
            corpus:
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
            - researchPlan
            - corpus
          additionalProperties: false
        issueMatrix:
          type: array
          items:
            type: object
            properties:
              issueId:
                type: string
                minLength: 1
                maxLength: 80
              status:
                type: string
                enum:
                  - coverage-complete
                  - coverage-gap
                  - conflicting-positions
                  - blocked-overlay
              missingKinds:
                type: array
                items:
                  type: string
                  enum:
                    - rule-record
                    - decision-record
                    - commentary
                maxItems: 3
              citations:
                type: array
                items:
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
                    kind:
                      type: string
                      enum:
                        - rule-record
                        - decision-record
                        - commentary
                    position:
                      type: string
                      enum:
                        - supports
                        - opposes
                        - context
                    anchor:
                      type: object
                      properties:
                        blockId:
                          type: string
                          minLength: 1
                          maxLength: 80
                        quote:
                          type: string
                          minLength: 1
                          maxLength: 1000
                      required:
                        - blockId
                        - quote
                      additionalProperties: false
                  required:
                    - source
                    - kind
                    - position
                    - anchor
                  additionalProperties: false
                maxItems: 60
              excluded:
                type: array
                items:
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
                    blockId:
                      type: string
                      minLength: 1
                      maxLength: 80
                    reason:
                      type: string
                      enum:
                        - other-jurisdiction
                        - outside-as-of-window
                  required:
                    - source
                    - blockId
                    - reason
                  additionalProperties: false
                maxItems: 60
            required:
              - issueId
              - status
              - missingKinds
              - citations
              - excluded
            additionalProperties: false
          minItems: 1
          maxItems: 15
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: coverage-of-supplied-synthetic-corpus-only
        unknownIssueIds:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 80
          maxItems: 15
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-research-plan
              - collect-missing-source-types
              - review-conflicting-positions
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allIssueChecklistsCovered:
              type: boolean
          required:
            - overlayMatches
            - allIssueChecklistsCovered
          additionalProperties: false
        riskFlags:
          type: array
          items:
            type: string
            enum:
              - overlay-mismatch
              - corpus-gap
              - conflicting-positions
          maxItems: 3
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - issueMatrix
        - assumptions
        - unknownIssueIds
        - recommendedActions
        - validation
        - riskFlags
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S107 synthetic closed corpus research evidence

Call checkCoverage(input) in scripts/check.cjs with a fixed synthetic research plan and bounded source records.

Retain eligible anchors, disclose dated or foreign exclusions, and report missing source kinds and competing positions.

Wait for a human reviewer. Coverage is limited to the supplied synthetic corpus.
