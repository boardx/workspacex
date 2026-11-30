---
name: sql-query
version: 1.0.1
capability_id: WX-WORK-S160
metadata:
  work:
    stableId: S160
    evalSuiteId: S160
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S160-sql-query.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: data/skills/write-query/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: github/awesome-copilot
        path: skills/postgresql-optimization/SKILL.md
        commit: 6c4d33b9cfca967a28bb2962ef4d55e4a384c88c
        license: MIT
        strategy: reference-only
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
        question:
          type: string
          minLength: 1
          maxLength: 2000
        fixtureView:
          type: object
          properties:
            name:
              type: string
              pattern: ^[a-z][a-z0-9_]{0,47}$
            snapshotSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            columns:
              type: array
              items:
                type: object
                properties:
                  name:
                    type: string
                    pattern: ^[a-z][a-z0-9_]{0,47}$
                  kind:
                    type: string
                    enum:
                      - group-label
                      - numeric-measure
                      - timestamp-with-zone
                      - restricted
                required:
                  - name
                  - kind
                additionalProperties: false
              minItems: 1
              maxItems: 50
          required:
            - name
            - snapshotSha256
            - columns
          additionalProperties: false
        spec:
          type: object
          properties:
            grain:
              type: array
              items:
                type: string
                pattern: ^[a-z][a-z0-9_]{0,47}$
              minItems: 1
              maxItems: 3
            measure:
              anyOf:
                - type: object
                  properties:
                    kind:
                      type: string
                      const: count
                  required:
                    - kind
                  additionalProperties: false
                - type: object
                  properties:
                    kind:
                      type: string
                      const: sum
                    field:
                      type: string
                      pattern: ^[a-z][a-z0-9_]{0,47}$
                  required:
                    - kind
                    - field
                  additionalProperties: false
                - type: object
                  properties:
                    kind:
                      type: string
                      const: ratio
                    numerator:
                      type: string
                      pattern: ^[a-z][a-z0-9_]{0,47}$
                    denominator:
                      type: string
                      pattern: ^[a-z][a-z0-9_]{0,47}$
                  required:
                    - kind
                    - numerator
                    - denominator
                  additionalProperties: false
            filters:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                    pattern: ^[a-z][a-z0-9_]{0,47}$
                  equals:
                    type: string
                    minLength: 1
                    maxLength: 120
                required:
                  - field
                  - equals
                additionalProperties: false
              maxItems: 4
            timeWindow:
              type: object
              properties:
                field:
                  type: string
                  pattern: ^[a-z][a-z0-9_]{0,47}$
                from:
                  type: string
                  format: date-time
                to:
                  type: string
                  format: date-time
                timezone:
                  type: string
                  const: UTC
              required:
                - field
                - from
                - to
                - timezone
              additionalProperties: false
            expectedMaxRows:
              type: integer
              minimum: 1
              maximum: 100000
          required:
            - grain
            - measure
            - filters
            - timeWindow
            - expectedMaxRows
          additionalProperties: false
      required:
        - syntheticOnly
        - question
        - fixtureView
        - spec
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            sourceAuthorityVerified:
              type: boolean
              const: false
            toolCalls:
              type: number
              const: 0
            status:
              type: string
              const: prepared-not-executed
            dialect:
              type: string
              const: postgresql
            sql:
              type: string
              minLength: 1
              maxLength: 16384
            sqlSha256:
              type: string
              pattern: ^[a-f0-9]{64}$
            parameters:
              type: array
              items:
                type: string
                minLength: 1
                maxLength: 120
              minItems: 2
              maxItems: 6
            schemaSnapshot:
              type: object
              properties:
                fixtureView:
                  type: string
                  pattern: ^[a-z][a-z0-9_]{0,47}$
                snapshotSha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                usedColumns:
                  type: array
                  items:
                    type: string
                    pattern: ^[a-z][a-z0-9_]{0,47}$
                  minItems: 1
                  maxItems: 12
              required:
                - fixtureView
                - snapshotSha256
                - usedColumns
              additionalProperties: false
            resultRowCap:
              type: number
              const: 100
            overflowSentinel:
              type: number
              const: 101
            probeColumns:
              type: array
              items:
                type: string
                const: zero_denominator
              maxItems: 1
          required:
            - sourceAuthorityVerified
            - toolCalls
            - status
            - dialect
            - sql
            - sqlSha256
            - parameters
            - schemaSnapshot
            - resultRowCap
            - overflowSentinel
            - probeColumns
          additionalProperties: false
        - type: object
          properties:
            sourceAuthorityVerified:
              type: boolean
              const: false
            toolCalls:
              type: number
              const: 0
            status:
              type: string
              const: needs-clarification
            code:
              type: string
              const: RESULT_ROW_BUDGET_EXCEEDED
            proposedAction:
              type: string
              const: choose-coarser-grain
          required:
            - sourceAuthorityVerified
            - toolCalls
            - status
            - code
            - proposedAction
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S160 single-view query preparation

Validate bounded synthetic fixture metadata and call planQuery(input) in scripts/plan.cjs.

Return the read-only template and its parameters separately. Never substitute parameters into the SQL or execute it.

The draft does not authorize a database, confirm schema provenance, or return query results.
