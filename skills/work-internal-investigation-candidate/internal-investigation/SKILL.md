---
name: internal-investigation
version: 0.1.0
capability_id: WX-WORK-S118
metadata:
  work:
    stableId: S118
    evalSuiteId: S118
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S118-internal-investigation.md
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
          const: organize-investigation-evidence
        scope:
          type: object
          properties:
            projectId:
              type: string
              minLength: 1
              maxLength: 80
            investigationId:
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
            - investigationId
            - jurisdiction
          additionalProperties: false
        plan:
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
            investigationId:
              type: string
              minLength: 1
              maxLength: 80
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
                  label:
                    type: string
                    minLength: 1
                    maxLength: 160
                required:
                  - issueId
                  - label
                additionalProperties: false
              minItems: 1
              maxItems: 20
          required:
            - source
            - investigationId
            - jurisdiction
            - issues
          additionalProperties: false
        evidenceIndex:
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
            entries:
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
                  originRef:
                    type: string
                    minLength: 1
                    maxLength: 80
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                  relation:
                    type: string
                    enum:
                      - supports
                      - contradicts
                      - context
                  custody:
                    type: string
                    enum:
                      - documented
                      - unverified
                required:
                  - issueId
                  - source
                  - originRef
                  - anchor
                  - relation
                  - custody
                additionalProperties: false
              maxItems: 60
          required:
            - source
            - entries
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - plan
        - evidenceIndex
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
            investigationId:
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
            - investigationId
            - jurisdiction
          additionalProperties: false
        summary:
          type: string
          enum:
            - pending-human-review
            - blocked-overlay
        sourceRefs:
          type: object
          properties:
            plan:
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
            evidenceIndex:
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
            - plan
            - evidenceIndex
          additionalProperties: false
        matrix:
          type: array
          items:
            type: object
            properties:
              issueId:
                type: string
                minLength: 1
                maxLength: 80
              label:
                type: string
                minLength: 1
                maxLength: 160
              status:
                type: string
                enum:
                  - supporting-only
                  - contradicting-only
                  - mixed
                  - context-only
                  - no-eligible-evidence
              eligible:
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
                    originRef:
                      type: string
                      minLength: 1
                      maxLength: 80
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                    relation:
                      type: string
                      enum:
                        - supports
                        - contradicts
                        - context
                    custody:
                      type: string
                      enum:
                        - documented
                        - unverified
                  required:
                    - issueId
                    - source
                    - originRef
                    - anchor
                    - relation
                    - custody
                  additionalProperties: false
                maxItems: 60
              excludedUnverified:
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
                    originRef:
                      type: string
                      minLength: 1
                      maxLength: 80
                    anchor:
                      type: string
                      minLength: 1
                      maxLength: 80
                    custody:
                      type: string
                      enum:
                        - documented
                        - unverified
                  required:
                    - issueId
                    - source
                    - originRef
                    - anchor
                    - custody
                  additionalProperties: false
                maxItems: 60
              originCounts:
                type: object
                properties:
                  supporting:
                    type: integer
                    minimum: 0
                    maximum: 60
                  contradicting:
                    type: integer
                    minimum: 0
                    maximum: 60
                required:
                  - supporting
                  - contradicting
                additionalProperties: false
            required:
              - issueId
              - label
              - status
              - eligible
              - excludedUnverified
              - originCounts
            additionalProperties: false
          maxItems: 20
        assumptions:
          type: array
          minItems: 2
          maxItems: 2
          items:
            - type: string
              const: synthetic-evidence-coverage-only
            - type: string
              const: repeat-origins-are-not-independent
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-plan
              - review-missing-evidence
              - verify-custody
              - review-competing-evidence
          maxItems: 4
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            allIssuesHaveEligibleEvidence:
              type: boolean
          required:
            - overlayMatches
            - allIssuesHaveEligibleEvidence
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - sourceRefs
        - matrix
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S118 synthetic investigation evidence coverage

Call organize(input) in scripts/organize.cjs with the bounded synthetic issue plan and individually anchored observations.

Keep documented custody distinct from unresolved custody. Preserve competing evidence and avoid counting repeated origins twice within a relation.

Return evidence coverage for human review. Do not infer culpability, contact anyone, or act on a finding.
