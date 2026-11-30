---
name: audit-support
version: 0.6.0
capability_id: WX-WORK-S086
metadata:
  work:
    stableId: S086
    evalSuiteId: S086
    domain: Finance & Investing
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v1/skills/S086-audit-support.md
        commit: a64a8f9c3f3187e13397fdb6cddcbbf37bb4c646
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
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        sources:
          type: object
          properties:
            postings:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - artifactId
                - sha256
              additionalProperties: false
            approvals:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - artifactId
                - sha256
              additionalProperties: false
          required:
            - postings
            - approvals
          additionalProperties: false
        postings:
          type: object
          properties:
            kind:
              type: string
              const: synthetic-journal-postings
            entries:
              type: array
              items:
                type: object
                properties:
                  entryId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  preparerId:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 100
                      - type: "null"
                  postedAt:
                    anyOf:
                      - type: string
                        format: date-time
                      - type: "null"
                required:
                  - entryId
                  - preparerId
                  - postedAt
                additionalProperties: false
              minItems: 1
              maxItems: 150
          required:
            - kind
            - entries
          additionalProperties: false
        approvals:
          type: object
          properties:
            kind:
              type: string
              const: synthetic-journal-approvals
            entries:
              type: array
              items:
                type: object
                properties:
                  approvalId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  entryId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  reviewerId:
                    anyOf:
                      - type: string
                        minLength: 1
                        maxLength: 100
                      - type: "null"
                  approvedAt:
                    anyOf:
                      - type: string
                        format: date-time
                      - type: "null"
                required:
                  - approvalId
                  - entryId
                  - reviewerId
                  - approvedAt
                additionalProperties: false
              maxItems: 300
          required:
            - kind
            - entries
          additionalProperties: false
      required:
        - projectId
        - sources
        - postings
        - approvals
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        sources:
          type: object
          properties:
            postings:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - artifactId
                - sha256
              additionalProperties: false
            approvals:
              type: object
              properties:
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                artifactId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - versionId
                - artifactId
                - sha256
              additionalProperties: false
          required:
            - postings
            - approvals
          additionalProperties: false
        status:
          type: string
          const: pending-review
        conclusions:
          type: array
          items:
            type: object
            properties:
              entryId:
                type: string
                minLength: 1
                maxLength: 100
              status:
                type: string
                enum:
                  - no-observed-exception
                  - exception
                  - unknown
              issues:
                type: array
                items:
                  type: string
                  enum:
                    - missing-approval
                    - conflicting-approvals
                    - missing-control-evidence
                    - ordering-indeterminate
                    - self-approval
                    - approved-after-posting
              approvalIds:
                type: array
                items:
                  type: string
                  minLength: 1
                  maxLength: 100
            required:
              - entryId
              - status
              - issues
              - approvalIds
            additionalProperties: false
        approvalIdsWithoutPosting:
          type: array
          items:
            type: string
            minLength: 1
            maxLength: 100
        humanDecisionRequired:
          type: boolean
          const: true
      required:
        - projectId
        - sources
        - status
        - conclusions
        - approvalIdsWithoutPosting
        - humanDecisionRequired
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# Journal authorization controls on raw synthetic evidence

Use only raw current posting and approval registers resolved by the server with authorization and fixed digests.

Join on exact journal IDs, distinguish incomplete and conflicting approvals, and report separation and timing exceptions only where evidenced. Never infer professional approval or control effectiveness. This synthetic read-only candidate does not grant source access.
