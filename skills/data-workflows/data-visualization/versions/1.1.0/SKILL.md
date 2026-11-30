---
name: data-visualization
version: 1.1.0
capability_id: WX-S020
metadata:
  work:
    stableId: S164
    evalSuiteId: S164
    domain: Data
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: boardx/workspacex
        path: requirements/work-stack-v2/skills/S164-data-visualization.md
        commit: ddddbec4292648eb90b1cd23d514e73290a29b05
        license: Apache-2.0
        strategy: original
        copied: false
    locales:
      - zh-CN
      - en-US
    jurisdictions:
      - CN
      - US
    inputSchema:
      type: object
      properties:
        question:
          type: string
          minLength: 1
          maxLength: 140
        intent:
          type: string
          const: trend
        audience:
          type: string
          const: dashboard
        mode:
          type: string
          const: spec
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
        dataset:
          type: object
          properties:
            datasetId:
              type: string
              minLength: 1
              maxLength: 100
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            timeWindow:
              type: object
              properties:
                from:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                to:
                  type: string
                  pattern: ^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
              required:
                - from
                - to
              additionalProperties: false
            timezone:
              type: string
              minLength: 1
              maxLength: 100
            unit:
              type: string
              minLength: 1
              maxLength: 100
            metric:
              type: string
              enum:
                - number
                - currency
                - ratio
            currency:
              type: string
              enum:
                - CNY
                - USD
            taxTreatment:
              type: string
              enum:
                - included
                - excluded
            denominator:
              type: string
              minLength: 1
              maxLength: 100
            rows:
              type: array
              items:
                type: object
                properties:
                  x:
                    type: string
                    pattern: ^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                  y:
                    anyOf:
                      - type: string
                        pattern: ^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$|^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$
                        maxLength: 40
                      - type: "null"
                  series:
                    type: string
                    minLength: 1
                    maxLength: 100
                required:
                  - x
                  - y
                  - series
                additionalProperties: false
              minItems: 1
              maxItems: 200
          required:
            - datasetId
            - sha256
            - timeWindow
            - timezone
            - unit
            - metric
            - rows
          additionalProperties: false
        validationGate:
          type: object
          properties:
            gate:
              type: string
              enum:
                - pass
                - pass-with-caveats
                - block
            ruleSetDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            requiredCaveats:
              type: array
              items:
                type: object
                properties:
                  ruleId:
                    type: string
                    minLength: 1
                    maxLength: 100
                  text:
                    type: string
                    minLength: 1
                    maxLength: 300
                required:
                  - ruleId
                  - text
                additionalProperties: false
              maxItems: 20
          required:
            - gate
            - ruleSetDigest
            - requiredCaveats
          additionalProperties: false
      required:
        - question
        - intent
        - audience
        - mode
        - locale
        - dataset
      additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
    outputSchema:
      anyOf:
        - type: object
          properties:
            intentResolved:
              type: string
              const: trend
            intentInferred:
              type: boolean
              const: false
            inputSha256Recomputed:
              type: string
              pattern: ^[0-9a-f]{64}$
            runtime:
              type: object
              properties:
                engine:
                  type: string
                  const: spec-only
                fontFamily:
                  type: string
                  const: not-rendered
                libVersions:
                  type: object
                  properties: {}
                  additionalProperties: false
              required:
                - engine
                - fontFamily
                - libVersions
              additionalProperties: false
            status:
              type: string
              const: partial
            charts:
              type: array
              items:
                type: object
                properties:
                  chartId:
                    type: string
                    const: C1
                  status:
                    type: string
                    const: ok
                  spec:
                    type: object
                    properties:
                      chartType:
                        type: string
                        enum:
                          - line
                          - bar-vertical
                      title:
                        type: string
                      subtitle:
                        type: string
                      x:
                        type: object
                        properties:
                          field:
                            type: string
                            const: x
                          label:
                            type: string
                          scale:
                            type: string
                            enum:
                              - time
                              - band
                        required:
                          - field
                          - label
                          - scale
                        additionalProperties: false
                      y:
                        type: object
                        properties:
                          field:
                            type: string
                            const: y
                          label:
                            type: string
                          unit:
                            type: string
                            minLength: 1
                            maxLength: 100
                          scale:
                            type: string
                            const: linear
                          zero:
                            type: boolean
                            const: true
                        required:
                          - field
                          - label
                          - unit
                          - scale
                          - zero
                        additionalProperties: false
                      series:
                        type: object
                        properties:
                          field:
                            type: string
                            const: series
                          palette:
                            type: string
                            const: okabe-ito
                          order:
                            type: array
                            items:
                              type: string
                              minLength: 1
                              maxLength: 100
                            minItems: 1
                            maxItems: 8
                        required:
                          - field
                          - palette
                          - order
                        additionalProperties: false
                      missing:
                        type: string
                        const: gap
                    required:
                      - chartType
                      - title
                      - subtitle
                      - x
                      - y
                      - series
                      - missing
                    additionalProperties: false
                  reconciliation:
                    type: object
                    properties:
                      pointsChecked:
                        type: integer
                        exclusiveMinimum: 0
                      mismatches:
                        type: array
                        items:
                          not: {}
                        maxItems: 0
                      points:
                        type: array
                        items:
                          type: object
                          properties:
                            seriesKey:
                              type: string
                              minLength: 1
                              maxLength: 100
                            xKey:
                              type: string
                              pattern: ^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                            plotted:
                              anyOf:
                                - type: string
                                  pattern: ^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$|^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$
                                  maxLength: 40
                                - type: "null"
                            source:
                              anyOf:
                                - type: string
                                  pattern: ^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$|^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$
                                  maxLength: 40
                                - type: "null"
                          required:
                            - seriesKey
                            - xKey
                            - plotted
                            - source
                          additionalProperties: false
                        minItems: 1
                        maxItems: 200
                    required:
                      - pointsChecked
                      - mismatches
                      - points
                    additionalProperties: false
                  dataTable:
                    type: array
                    items:
                      type: object
                      properties:
                        x:
                          type: string
                          pattern: ^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$
                        y:
                          anyOf:
                            - type: string
                              pattern: ^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$|^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$
                              maxLength: 40
                            - type: "null"
                        series:
                          type: string
                          minLength: 1
                          maxLength: 100
                      required:
                        - x
                        - y
                        - series
                      additionalProperties: false
                    minItems: 1
                    maxItems: 200
                  visualCheck:
                    type: string
                    const: not-performed
                  visualIssues:
                    type: array
                    items:
                      not: {}
                    maxItems: 0
                  annotations:
                    type: array
                    items:
                      type: object
                      properties:
                        source:
                          type: string
                          enum:
                            - caveat
                            - method
                        ruleId:
                          type: string
                          minLength: 1
                          maxLength: 100
                        text:
                          type: string
                      required:
                        - source
                        - text
                      additionalProperties: false
                  altText:
                    type: string
                    maxLength: 200
                  rejectedAlternatives:
                    type: array
                    items:
                      type: object
                      properties:
                        chartType:
                          type: string
                          const: dual-axis
                        reason:
                          type: string
                      required:
                        - chartType
                        - reason
                      additionalProperties: false
                    minItems: 1
                    maxItems: 1
                required:
                  - chartId
                  - status
                  - spec
                  - reconciliation
                  - dataTable
                  - visualCheck
                  - visualIssues
                  - annotations
                  - altText
                  - rejectedAlternatives
                additionalProperties: false
              minItems: 1
              maxItems: 1
          required:
            - intentResolved
            - intentInferred
            - inputSha256Recomputed
            - runtime
            - status
            - charts
          additionalProperties: false
        - type: object
          properties:
            intentResolved:
              type: string
              const: trend
            intentInferred:
              type: boolean
              const: false
            inputSha256Recomputed:
              type: string
              pattern: ^[0-9a-f]{64}$
            runtime:
              type: object
              properties:
                engine:
                  type: string
                  const: spec-only
                fontFamily:
                  type: string
                  const: not-rendered
                libVersions:
                  type: object
                  properties: {}
                  additionalProperties: false
              required:
                - engine
                - fontFamily
                - libVersions
              additionalProperties: false
            status:
              type: string
              const: refused
            charts:
              type: array
              items:
                not: {}
              maxItems: 0
            error:
              anyOf:
                - type: object
                  properties:
                    code:
                      type: string
                      const: UPSTREAM_GATE_BLOCKED
                    blockingRuleIds:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                  required:
                    - code
                    - blockingRuleIds
                  additionalProperties: false
                - type: object
                  properties:
                    code:
                      type: string
                      const: INPUT_HASH_MISMATCH
                    expected:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                    actual:
                      type: string
                      pattern: ^[0-9a-f]{64}$
                  required:
                    - code
                    - expected
                    - actual
                  additionalProperties: false
                - type: object
                  properties:
                    code:
                      type: string
                      const: DENOMINATOR_MISSING
                  required:
                    - code
                  additionalProperties: false
                - type: object
                  properties:
                    code:
                      type: string
                      const: UNIT_MISSING
                    columns:
                      type: array
                      items:
                        type: string
                        minLength: 1
                        maxLength: 100
                  required:
                    - code
                    - columns
                  additionalProperties: false
                - type: object
                  properties:
                    code:
                      type: string
                      const: OUTPUT_INVARIANT_VIOLATION
                    invariant:
                      type: string
                      minLength: 1
                      maxLength: 100
                  required:
                    - code
                    - invariant
                  additionalProperties: false
          required:
            - intentResolved
            - intentInferred
            - inputSha256Recomputed
            - runtime
            - status
            - charts
            - error
          additionalProperties: false
      $schema: http://json-schema.org/draft-07/schema#
---

# Dashboard trend specification

Call dashboardSpec from scripts/dashboard-spec.cjs only for a bounded trend in dashboard spec mode.

Preserve values and gaps; show recorded units, time window and caveats. This version provides specification-only candidate evidence.

The legacy offline rendering contract and provenance remain under references/runtime.md and PROVENANCE.json.
