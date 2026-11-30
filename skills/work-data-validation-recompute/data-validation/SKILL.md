---
name: data-validation
version: 2.0.0
capability_id: WX-WORK-S158
metadata:
  work:
    stableId: S158
    evalSuiteId: S158
    domain: Data & Research
    riskClass: medium
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S158-data-validation.md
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
        claim:
          type: object
          properties:
            definitionRef:
              type: string
              minLength: 1
              maxLength: 120
            value:
              type: integer
              minimum: -9007199254740991
              maximum: 9007199254740991
            unit:
              type: string
              minLength: 1
              maxLength: 120
            window:
              type: array
              minItems: 2
              maxItems: 2
              items:
                - type: string
                  format: date-time
                - type: string
                  format: date-time
          required:
            - definitionRef
            - value
            - unit
            - window
          additionalProperties: false
        definition:
          anyOf:
            - type: object
              properties:
                status:
                  type: string
                  const: missing
              required:
                - status
              additionalProperties: false
            - type: object
              properties:
                status:
                  type: string
                  const: unreadable
              required:
                - status
              additionalProperties: false
            - type: object
              properties:
                status:
                  type: string
                  const: synthetic-fixture
                ref:
                  type: string
                  minLength: 1
                  maxLength: 120
                unit:
                  type: string
                  minLength: 1
                  maxLength: 120
                window:
                  type: array
                  minItems: 2
                  maxItems: 2
                  items:
                    - type: string
                      format: date-time
                    - type: string
                      format: date-time
                groups:
                  type: array
                  items:
                    type: string
                    minLength: 1
                    maxLength: 120
                  minItems: 2
                  maxItems: 50
              required:
                - status
                - ref
                - unit
                - window
                - groups
              additionalProperties: false
        snapshot:
          anyOf:
            - type: object
              properties:
                ref:
                  type: string
                  minLength: 1
                  maxLength: 120
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                unit:
                  type: string
                  minLength: 1
                  maxLength: 120
                window:
                  type: array
                  minItems: 2
                  maxItems: 2
                  items:
                    - type: string
                      format: date-time
                    - type: string
                      format: date-time
                rows:
                  type: array
                  items:
                    type: array
                    minItems: 2
                    maxItems: 2
                    items:
                      - type: string
                        minLength: 1
                        maxLength: 120
                      - type: integer
                        minimum: -9007199254740991
                        maximum: 9007199254740991
                  maxItems: 50
              required:
                - ref
                - sha256
                - unit
                - window
                - rows
              additionalProperties: false
            - type: "null"
      required:
        - syntheticOnly
        - claim
        - definition
        - snapshot
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        status:
          type: string
          enum:
            - match
            - mismatch
            - unverifiable
        reason:
          anyOf:
            - type: string
              enum:
                - definition-missing
                - definition-unreadable
                - definition-mismatch
                - observation-missing
                - snapshot-mismatch
                - unit-mismatch
                - window-mismatch
                - group-coverage-mismatch
                - integer-overflow
            - type: "null"
        definitionRef:
          type: string
          minLength: 1
          maxLength: 120
        snapshotRef:
          anyOf:
            - type: string
              minLength: 1
              maxLength: 120
            - type: "null"
        snapshotSha256:
          anyOf:
            - type: string
              pattern: ^[a-f0-9]{64}$
            - type: "null"
        claimedValue:
          type: integer
          minimum: -9007199254740991
          maximum: 9007199254740991
        recomputedValue:
          anyOf:
            - type: integer
              minimum: -9007199254740991
              maximum: 9007199254740991
            - type: "null"
        difference:
          anyOf:
            - type: integer
              minimum: -9007199254740991
              maximum: 9007199254740991
            - type: "null"
      required:
        - status
        - reason
        - definitionRef
        - snapshotRef
        - snapshotSha256
        - claimedValue
        - recomputedValue
        - difference
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S158 synthetic independent sum recomputation candidate

Validate input against the declared schema, then call recompute(request) from scripts/recompute.cjs.

The input is a synthetic definition fixture and a frozen observation snapshot. The observation hash is SHA-256 of JSON.stringify([ref, unit, window, rows]).

Treat missing, inaccessible, incompatible, or altered evidence as unverifiable. The difference is claimed minus recomputed.

The snapshot hash detects changed bytes against the supplied digest. It grants no authorization and supplies no evidence of provenance. Native definition and observation authorization remain pending.
