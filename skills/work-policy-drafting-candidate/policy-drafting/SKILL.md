---
name: policy-drafting
version: 0.1.0
capability_id: WX-WORK-S111
metadata:
  work:
    stableId: S111
    evalSuiteId: S111
    domain: Legal & Compliance
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S111-policy-drafting.md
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
          const: assemble-policy-review-draft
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
            sections:
              type: array
              items:
                type: object
                properties:
                  sectionId:
                    type: string
                    minLength: 1
                    maxLength: 80
                  text:
                    type: string
                    minLength: 1
                    maxLength: 1500
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 80
                required:
                  - sectionId
                  - text
                  - anchor
                additionalProperties: false
              maxItems: 20
          required:
            - source
            - policyId
            - jurisdiction
            - sections
          additionalProperties: false
        changeBrief:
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
            baselineVersionId:
              type: string
              minLength: 1
              maxLength: 80
            changes:
              type: array
              items:
                anyOf:
                  - type: object
                    properties:
                      intent:
                        type: string
                        const: replace
                      sectionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      expectedTextSha256:
                        type: string
                        pattern: ^[a-f0-9]{64}$
                      proposedText:
                        type: string
                        minLength: 1
                        maxLength: 1500
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - intent
                      - sectionId
                      - expectedTextSha256
                      - proposedText
                      - anchor
                    additionalProperties: false
                  - type: object
                    properties:
                      intent:
                        type: string
                        const: add
                      sectionId:
                        type: string
                        minLength: 1
                        maxLength: 80
                      proposedText:
                        type: string
                        minLength: 1
                        maxLength: 1500
                      anchor:
                        type: string
                        minLength: 1
                        maxLength: 80
                    required:
                      - intent
                      - sectionId
                      - proposedText
                      - anchor
                    additionalProperties: false
              minItems: 1
              maxItems: 20
          required:
            - source
            - policyId
            - jurisdiction
            - baselineVersionId
            - changes
          additionalProperties: false
      required:
        - syntheticOnly
        - intent
        - scope
        - baseline
        - changeBrief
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
            - blocked-source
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
            changeBrief:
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
            - changeBrief
          additionalProperties: false
        draftSections:
          type: array
          items:
            type: object
            properties:
              sectionId:
                type: string
                minLength: 1
                maxLength: 80
              text:
                type: string
                minLength: 1
                maxLength: 1500
              origin:
                type: string
                enum:
                  - baseline
                  - change-brief
              anchor:
                type: string
                minLength: 1
                maxLength: 80
            required:
              - sectionId
              - text
              - origin
              - anchor
            additionalProperties: false
          maxItems: 40
        findings:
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
                  - drafted-replacement
                  - drafted-addition
                  - section-missing
                  - already-present
                  - expected-text-mismatch
              briefAnchor:
                type: string
                minLength: 1
                maxLength: 80
              baselineAnchor:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 80
                  - type: "null"
            required:
              - sectionId
              - status
              - briefAnchor
              - baselineAnchor
            additionalProperties: false
          maxItems: 20
        assumptions:
          type: array
          minItems: 1
          maxItems: 1
          items:
            - type: string
              const: synthetic-review-draft-only
        recommendedActions:
          type: array
          items:
            type: string
            enum:
              - select-matching-policy-and-brief
              - confirm-current-section
              - review-proposed-draft
          maxItems: 3
        validation:
          type: object
          properties:
            overlayMatches:
              type: boolean
            baselineMatchesBrief:
              type: boolean
          required:
            - overlayMatches
            - baselineMatchesBrief
          additionalProperties: false
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - scope
        - summary
        - evidence
        - draftSections
        - findings
        - assumptions
        - recommendedActions
        - validation
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S111 synthetic policy draft assembly

Call assemble(input) in scripts/draft.cjs with fixed synthetic baseline text and source-anchored proposed language.

Check policy identity, jurisdiction and baseline version. Require the exact old text digest before replacement and preserve untouched language.

Return a draft for human review. Do not infer policy or publish changes.
