---
name: transaction-materials
version: 0.1.0
capability_id: WX-WORK-S101
metadata:
  work:
    stableId: S101
    evalSuiteId: S101
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S101-transaction-materials.md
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
        scope:
          type: string
          const: offline-materials-packet
        required:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              currentRevision:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
            required:
              - slot
              - currentRevision
            additionalProperties: false
          minItems: 1
          maxItems: 24
        materials:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              revision:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRef:
                anyOf:
                  - type: string
                    pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                  - type: "null"
            required:
              - slot
              - revision
              - evidenceRef
            additionalProperties: false
          maxItems: 48
      required:
        - syntheticOnly
        - scope
        - required
        - materials
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        findings:
          type: array
          items:
            type: object
            properties:
              slot:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              currentRevision:
                type: string
                pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
              evidenceRefs:
                type: array
                items:
                  type: string
                  pattern: ^[A-Za-z][A-Za-z0-9._-]{0,79}$
                maxItems: 48
              status:
                type: string
                enum:
                  - present
                  - missing
                  - stale
                  - uncited
                  - conflicting
            required:
              - slot
              - currentRevision
              - evidenceRefs
              - status
            additionalProperties: false
          minItems: 1
          maxItems: 24
        humanReviewRequired:
          type: boolean
          const: true
      required:
        - findings
        - humanReviewRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S101 offline transaction packet inventory

Call check(input) in scripts/check.cjs to compare synthetic packet slots with declared material revisions.

Preserve missing, stale, uncited and conflicting entries for human review.
