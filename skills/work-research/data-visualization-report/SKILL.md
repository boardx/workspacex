---
name: data-visualization-report
version: 1.0.2
capability_id: WX-WORK-S164
metadata:
  work:
    stableId: S164
    domain: "Data"
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/data-visualization/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/scientific-visualization/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S164
    inputSchema:
      type: object
      properties:
        question:
          type: string
        intent:
          enum:
            - trend
            - rank
            - part-to-whole
            - distribution
            - correlation
            - vs-target
            - composition-over-time
            - flow
        dataset:
          type: object
          properties:
            datasetId:
              type: string
            sha256:
              type: string
              pattern: ^[0-9a-f]{64}$
            columns:
              type: array
              items:
                type: object
                properties:
                  name:
                    type: string
                  role:
                    enum:
                      - x
                      - y
                      - series
                      - lower
                      - upper
                      - target
                      - weight
                  unit:
                    type: string
                  kind:
                    enum:
                      - number
                      - decimal-string
                      - date
                      - category
                  timezone:
                    type: string
                required:
                  - name
                  - role
                  - kind
                additionalProperties: false
            rows:
              type: array
              items:
                type: object
                additionalProperties:
                  type:
                    - string
                    - number
                    - 'null'
              maxItems: 50000
            denominator:
              type: string
            timeWindow:
              type: object
              properties:
                from:
                  type: string
                to:
                  type: string
              required:
                - from
                - to
              additionalProperties: false
          required:
            - datasetId
            - sha256
            - columns
            - rows
          additionalProperties: false
        validationGate:
          type: object
          properties:
            gate:
              enum:
                - pass
                - pass-with-caveats
                - block
            ruleSetDigest:
              type: string
            requiredCaveats:
              type: array
              items:
                type: object
                properties:
                  ruleId:
                    type: string
                  text:
                    type: string
                required:
                  - ruleId
                  - text
                additionalProperties: false
          required:
            - gate
            - ruleSetDigest
            - requiredCaveats
          additionalProperties: false
        audience:
          enum:
            - internal-analysis
            - weekly-review
            - board
            - dashboard
        mode:
          enum:
            - static
            - spec
        locale:
          enum:
            - zh-CN
            - en-US
        maxCharts:
          type: integer
          minimum: 1
          maximum: 8
      required:
        - question
        - dataset
        - audience
        - mode
        - locale
      additionalProperties: false
      allOf:
        - if:
            required:
              - audience
            properties:
              audience:
                const: board
          then:
            required:
              - validationGate
        - if:
            required:
              - mode
            properties:
              mode:
                const: spec
          then:
            properties:
              audience:
                const: dashboard
    outputSchema:
      type: object
      properties:
        status:
          enum:
            - rendered
            - partial
            - refused
        intentResolved:
          enum:
            - trend
            - rank
            - part-to-whole
            - distribution
            - correlation
            - vs-target
            - composition-over-time
            - flow
        intentInferred:
          type: boolean
        inputSha256Recomputed:
          type: string
        charts:
          type: array
          items:
            type: object
            properties:
              chartId:
                type: string
              status:
                enum:
                  - ok
                  - failed
              spec:
                type: object
                properties:
                  chartType:
                    enum:
                      - line
                      - bar-vertical
                      - bar-horizontal
                      - stacked-bar
                      - pie
                      - histogram
                      - strip
                      - scatter
                      - hexbin
                      - bullet
                      - small-multiples
                  x:
                    type: object
                    properties:
                      field:
                        type: string
                      scale:
                        enum:
                          - time
                          - band
                          - linear
                      label:
                        type: string
                    required:
                      - field
                      - scale
                      - label
                    additionalProperties: false
                  y:
                    type: object
                    properties:
                      field:
                        type: string
                      scale:
                        enum:
                          - linear
                          - log
                      zero:
                        type: boolean
                      zeroRationale:
                        type: string
                        minLength: 1
                      label:
                        type: string
                      unit:
                        type: string
                    required:
                      - field
                      - scale
                      - zero
                      - label
                      - unit
                    additionalProperties: false
                    allOf:
                      - if:
                          required:
                            - zero
                          properties:
                            zero:
                              const: false
                        then:
                          required:
                            - zeroRationale
                  series:
                    type: object
                    properties:
                      field:
                        type: string
                      palette:
                        enum:
                          - okabe-ito
                          - sequential
                          - diverging
                      order:
                        type: array
                        items:
                          type: string
                    required:
                      - field
                      - palette
                      - order
                    additionalProperties: false
                  uncertainty:
                    type: object
                    properties:
                      lowerField:
                        type: string
                      upperField:
                        type: string
                      source:
                        const: S161
                    required:
                      - lowerField
                      - upperField
                      - source
                    additionalProperties: false
                  missing:
                    const: gap
                  title:
                    type: string
                  subtitle:
                    type: string
                required:
                  - chartType
                  - x
                  - y
                  - missing
                  - title
                  - subtitle
                additionalProperties: false
              files:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - png
                        - pdf
                        - svg
                        - csv
                        - py
                    path:
                      type: string
                    sha256:
                      type: string
                  required:
                    - kind
                    - path
                    - sha256
                  additionalProperties: false
              reconciliation:
                type: object
                properties:
                  pointsChecked:
                    type: number
                  mismatches:
                    type: array
                    items:
                      type: object
                      properties:
                        seriesKey:
                          type: string
                        xKey:
                          type: string
                        plotted:
                          type: string
                        source:
                          type: string
                      required:
                        - seriesKey
                        - xKey
                        - plotted
                        - source
                      additionalProperties: false
                required:
                  - pointsChecked
                  - mismatches
                additionalProperties: false
              visualCheck:
                enum:
                  - passed
                  - issues-found
                  - not-performed
              visualIssues:
                type: array
                items:
                  enum:
                    - missing-glyph
                    - label-clipped
                    - legend-overlap
                    - low-contrast
                    - too-many-series
              annotations:
                type: array
                items:
                  type: object
                  properties:
                    source:
                      enum:
                        - caveat
                        - method
                        - truncation
                        - causation-disclaimer
                    ruleId:
                      type: string
                    text:
                      type: string
                  required:
                    - source
                    - text
                  additionalProperties: false
              altText:
                type: string
                minLength: 1
                maxLength: 200
              rejectedAlternatives:
                type: array
                items:
                  type: object
                  properties:
                    chartType:
                      enum:
                        - line
                        - bar-vertical
                        - bar-horizontal
                        - stacked-bar
                        - pie
                        - histogram
                        - strip
                        - scatter
                        - hexbin
                        - bullet
                        - small-multiples
                    reason:
                      type: string
                  required:
                    - chartType
                    - reason
                  additionalProperties: false
                minItems: 1
            required:
              - chartId
              - status
              - spec
              - reconciliation
              - visualCheck
              - visualIssues
              - annotations
              - altText
              - rejectedAlternatives
            additionalProperties: false
          maxItems: 8
        error:
          anyOf:
            - type: object
              properties:
                code:
                  const: UPSTREAM_GATE_BLOCKED
                blockingRuleIds:
                  type: array
                  items:
                    type: string
              required:
                - code
                - blockingRuleIds
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: INPUT_HASH_MISMATCH
                expected:
                  type: string
                actual:
                  type: string
              required:
                - code
                - expected
                - actual
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: INTENT_AMBIGUOUS
                candidates:
                  type: array
                  items:
                    enum:
                      - trend
                      - rank
                      - part-to-whole
                      - distribution
                      - correlation
                      - vs-target
                      - composition-over-time
                      - flow
              required:
                - code
                - candidates
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: UNIT_MISSING
                columns:
                  type: array
                  items:
                    type: string
              required:
                - code
                - columns
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: DENOMINATOR_MISSING
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: DATASET_TOO_LARGE
                rows:
                  type: number
                limit:
                  const: 50000
              required:
                - code
                - rows
                - limit
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: RENDER_RUNTIME_UNAVAILABLE
                retryable:
                  const: true
              required:
                - code
                - retryable
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: FONT_UNAVAILABLE
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: MODE_AUDIENCE_CONFLICT
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: VALIDATION_GATE_REQUIRED
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: OUTPUT_INVARIANT_VIOLATION
                invariant:
                  type: string
              required:
                - code
                - invariant
              additionalProperties: false
        runtime:
          type: object
          properties:
            engine:
              enum:
                - matplotlib-agg
                - spec-only
            fontFamily:
              type: string
            libVersions:
              type: object
              additionalProperties:
                type: string
          required:
            - engine
            - fontFamily
            - libVersions
          additionalProperties: false
      required:
        - status
        - intentResolved
        - intentInferred
        - inputSha256Recomputed
        - charts
        - runtime
      additionalProperties: false
      allOf:
        - if:
            required:
              - status
            properties:
              status:
                const: refused
          then:
            required:
              - error
            properties:
              charts:
                maxItems: 0
---

# 数据可视化（S164）

> Work Skill · v2 实体编号 S164 · 领域 Data
> 依据 `requirements/work-stack-v2/skills/S164-data-visualization.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

把上游已经算好、已经校验过的结果表变成「读者一眼能读对」的图：选对图型、编码不失真、中文标签不缺字、单位/分母/时间窗写在图上，并交付图值 ↔ 结果表逐点对账与可复现渲染脚本。

## 绘图前先检查上游校验

- 若 `validationGate.gate = "block"`，立即返回符合输出契约的 JSON，设 `status = "refused"`、`charts = []` 和 `error.code = "UPSTREAM_GATE_BLOCKED"`。错误中的 `blockingRuleIds` 仅取上游提供的规则引用，无引用时返回空数组。此分支优先于渲染、字体和图型检查，也适用于董事会等受众。
- 若闸门为 `pass-with-caveats`，保留原文，每条限定条件写入相应图表的 `annotations` 后继续。使用上游已核验的数据，保留缺失值与零值的区别。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S164-data-visualization.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S164-data-visualization.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：（见实体文档）
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`data/skills/data-visualization/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `K-Dense-AI/claude-scientific-skills`（`skills/scientific-visualization/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S164 的行；本文件不复述矩阵。
