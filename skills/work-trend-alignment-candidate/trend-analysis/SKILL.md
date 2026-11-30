---
name: trend-analysis
version: 1.0.1
capability_id: WX-WORK-S168
metadata:
  work:
    stableId: S168
    evalSuiteId: S168
    domain: Data & Research
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S168-trend-analysis.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
      - repo: anthropics/knowledge-work-plugins
        path: data/skills/statistical-analysis/SKILL.md
        commit: da38ec1ee89d41e5380e652a97382695003396e7
        license: Apache-2.0
        strategy: reference-only
        copied: false
      - repo: K-Dense-AI/claude-scientific-skills
        path: skills/statsmodels/references/time_series.md
        commit: 49c6e97775eaa18ba791bebe23162a70ae601c18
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
          maxLength: 300
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        series:
          type: object
          properties:
            seriesId:
              type: string
              minLength: 1
              maxLength: 100
            measure:
              type: string
              minLength: 1
              maxLength: 100
            unit:
              type: string
              minLength: 1
              maxLength: 100
            aggregation:
              type: string
              enum:
                - sum
                - mean
                - last
                - rate
            frequency:
              type: string
              const: monthly
            timezone:
              type: string
              const: UTC
            evidence:
              type: object
              properties:
                sourceId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
          required:
            - seriesId
            - measure
            - unit
            - aggregation
            - frequency
            - timezone
            - evidence
          additionalProperties: false
        window:
          type: object
          properties:
            from:
              type: string
              pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
            to:
              type: string
              pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
          required:
            - from
            - to
          additionalProperties: false
        monthly:
          type: array
          items:
            type: object
            properties:
              period:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              value:
                anyOf:
                  - type: integer
                    minimum: -1000000000
                    maximum: 1000000000
                  - type: "null"
            required:
              - period
              - value
            additionalProperties: false
          maxItems: 120
        definitionBreaks:
          type: array
          items:
            type: object
            properties:
              effectiveFrom:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              kind:
                type: string
                const: definition-change
              evidence:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
            required:
              - effectiveFrom
              - kind
              - evidence
            additionalProperties: false
          maxItems: 10
      required:
        - syntheticOnly
        - question
        - projectId
        - series
        - window
        - monthly
        - definitionBreaks
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      type: object
      properties:
        projectId:
          type: string
          minLength: 1
          maxLength: 100
        series:
          type: object
          properties:
            seriesId:
              type: string
              minLength: 1
              maxLength: 100
            measure:
              type: string
              minLength: 1
              maxLength: 100
            unit:
              type: string
              minLength: 1
              maxLength: 100
            aggregation:
              type: string
              enum:
                - sum
                - mean
                - last
                - rate
            frequency:
              type: string
              const: monthly
            timezone:
              type: string
              const: UTC
            evidence:
              type: object
              properties:
                sourceId:
                  type: string
                  minLength: 1
                  maxLength: 100
                versionId:
                  type: string
                  minLength: 1
                  maxLength: 100
                sha256:
                  type: string
                  pattern: ^[a-f0-9]{64}$
                anchor:
                  type: string
                  minLength: 1
                  maxLength: 100
              required:
                - sourceId
                - versionId
                - sha256
                - anchor
              additionalProperties: false
          required:
            - seriesId
            - measure
            - unit
            - aggregation
            - frequency
            - timezone
            - evidence
          additionalProperties: false
        observations:
          type: object
          properties:
            from:
              type: string
              pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
            to:
              type: string
              pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
            observedPeriods:
              type: integer
              minimum: 0
              maximum: 120
            missingPeriods:
              type: array
              items:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              maxItems: 120
          required:
            - from
            - to
            - observedPeriods
            - missingPeriods
          additionalProperties: false
        comparableSegment:
          type: object
          properties:
            from:
              type: string
              pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
            to:
              type: string
              pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
            missingPeriods:
              type: array
              items:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              maxItems: 120
            expectedPeriods:
              type: integer
              minimum: 1
              maximum: 120
          required:
            - from
            - to
            - missingPeriods
            - expectedPeriods
          additionalProperties: false
        definitionBreaks:
          type: array
          items:
            type: object
            properties:
              effectiveFrom:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              kind:
                type: string
                const: definition-change
              evidence:
                type: object
                properties:
                  sourceId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  versionId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  sha256:
                    type: string
                    pattern: ^[a-f0-9]{64}$
                  anchor:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - sourceId
                  - versionId
                  - sha256
                  - anchor
                additionalProperties: false
            required:
              - effectiveFrom
              - kind
              - evidence
            additionalProperties: false
          maxItems: 10
        seasonalMethod:
          type: string
          enum:
            - yoy-only
            - none
        comparisons:
          type: array
          items:
            type: object
            properties:
              period:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              priorYearPeriod:
                type: string
                pattern: ^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$
              currentValue:
                type: integer
                minimum: -1000000000
                maximum: 1000000000
              priorYearValue:
                type: integer
                minimum: -1000000000
                maximum: 1000000000
              delta:
                type: integer
                minimum: -2000000000
                maximum: 2000000000
            required:
              - period
              - priorYearPeriod
              - currentValue
              - priorYearValue
              - delta
            additionalProperties: false
          maxItems: 108
        preparationStatus:
          type: string
          enum:
            - comparisons-prepared
            - insufficient-length
            - too-many-missing
        persistence:
          type: string
          const: indeterminate
        allowedAssertion:
          type: string
          const: omit
        trendTest:
          type: object
          properties:
            notRun:
              type: string
              const: inference-not-implemented
          required:
            - notRun
          additionalProperties: false
        sourceAuthorityVerified:
          type: boolean
          const: false
      required:
        - projectId
        - series
        - observations
        - comparableSegment
        - definitionBreaks
        - seasonalMethod
        - comparisons
        - preparationStatus
        - persistence
        - allowedAssertion
        - trendTest
        - sourceAuthorityVerified
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# S168 monthly series alignment

Validate a bounded synthetic monthly fixture and call alignTrend(input) in scripts/align.cjs.

Use comparable months only and never bridge a declared definition break.

Return descriptive comparisons and explicit omissions. Do not infer persistence, estimate change points or forecast.
