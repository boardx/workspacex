---
name: data-exploration
version: 1.0.3
capability_id: WX-WORK-S157
metadata:
  work:
    stableId: S157
    domain: "Data"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - sandbox.exec
        - warehouse.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/explore-data/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "K-Dense-AI/claude-scientific-skills（本地 clone 目录 `upstream/kdense`）"
        path: "skills/exploratory-data-analysis/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S157
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - question-scan
            - profile
            - experiment-precheck
        question:
          type: string
          maxLength: 1000
        datasets:
          type: array
          items:
            type: object
            properties:
              datasetRef:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        const: file
                      fileId:
                        type: string
                    required:
                      - kind
                      - fileId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: query-snapshot
                      snapshotId:
                        type: string
                    required:
                      - kind
                      - snapshotId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: table
                      connectorCategory:
                        const: warehouse.read
                      tableName:
                        type: string
                    required:
                      - kind
                      - connectorCategory
                      - tableName
                    additionalProperties: false
              role:
                enum:
                  - fact
                  - dimension
                  - assignment
                  - exposure
                  - outcome
              sheet:
                type: string
              jsonPath:
                type: string
              declaredGrain:
                type: array
                items:
                  type: string
            required:
              - datasetRef
            additionalProperties: false
          minItems: 1
          maxItems: 8
        targetColumn:
          type: string
        timeColumn:
          type: string
        expectedCadence:
          enum:
            - PT5M
            - PT15M
            - PT1H
            - P1D
            - P1W
            - P1M
        experiment:
          type: object
          properties:
            unitKey:
              type: string
            armColumn:
              type: string
            designedAllocation:
              type: object
              additionalProperties:
                type: number
            startAt:
              type: string
            endAt:
              type: string
            blindedMetrics:
              type: array
              items:
                type: string
              minItems: 1
          required:
            - unitKey
            - armColumn
            - designedAllocation
            - startAt
            - endAt
            - blindedMetrics
          additionalProperties: false
        domainProfile:
          enum:
            - general
            - supply-chain
            - energy-timeseries
            - security-telemetry
        jurisdiction:
          enum:
            - CN
            - US
            - other
        fullScanRowLimit:
          type: integer
          minimum: 10000
          maximum: 20000000
        minCellSize:
          type: integer
          minimum: 5
        maxCandidates:
          type: integer
          minimum: 1
          maximum: 20
      required:
        - mode
        - datasets
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: question-scan
          then:
            required:
              - question
            properties:
              question:
                minLength: 1
        - if:
            properties:
              mode:
                const: experiment-precheck
          then:
            required:
              - experiment
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - question-scan
            - profile
            - experiment-precheck
        domainProfile:
          enum:
            - general
            - supply-chain
            - energy-timeseries
            - security-telemetry
        profileSource:
          enum:
            - input
            - digital-human-default
            - fallback
        datasets:
          type: array
          items:
            type: object
            properties:
              datasetRef:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        const: file
                      fileId:
                        type: string
                    required:
                      - kind
                      - fileId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: query-snapshot
                      snapshotId:
                        type: string
                    required:
                      - kind
                      - snapshotId
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: table
                      connectorCategory:
                        const: warehouse.read
                      tableName:
                        type: string
                    required:
                      - kind
                      - connectorCategory
                      - tableName
                    additionalProperties: false
              manifest:
                type: object
                properties:
                  sha256:
                    type: string
                  bytes:
                    type: number
                  format:
                    type: string
                  rowCount:
                    type: number
                  columnCount:
                    type: number
                  sheet:
                    type: string
                  jsonPath:
                    type: string
                  snapshotAt:
                    type: string
                required:
                  - format
                  - rowCount
                  - columnCount
                additionalProperties: false
              sampling:
                type: object
                properties:
                  basis:
                    enum:
                      - full
                      - sample
                  method:
                    const: time-stratified
                  fraction:
                    type: number
                  seed:
                    type: number
                required:
                  - basis
                additionalProperties: false
              grain:
                type: object
                properties:
                  hypothesis:
                    type: array
                    items:
                      type: string
                  status:
                    enum:
                      - verified
                      - refuted
                      - unverified
                  duplicateKeyCount:
                    type: number
                  duplicatePattern:
                    enum:
                      - exact-row
                      - measure-differs
                      - version-differs
                required:
                  - hypothesis
                  - status
                additionalProperties: false
              columns:
                type: array
                items:
                  type: object
                  properties:
                    name:
                      type: string
                    role:
                      enum:
                        - identifier
                        - dimension
                        - metric
                        - temporal
                        - text
                        - boolean
                        - structural
                    roleEvidence:
                      type: string
                    nullRate:
                      type: number
                      minimum: 0
                      maximum: 1
                    distinctCount:
                      anyOf:
                        - type: number
                        - const: <10
                    cardinalityRatio:
                      type: number
                      minimum: 0
                      maximum: 1
                    topValues:
                      type: array
                      items:
                        type: object
                        properties:
                          value:
                            type: string
                          count:
                            anyOf:
                              - type: number
                              - const: <10
                        required:
                          - value
                          - count
                        additionalProperties: false
                    numeric:
                      type: object
                      properties:
                        p1:
                          type: number
                        p5:
                          type: number
                        p25:
                          type: number
                        p50:
                          type: number
                        p75:
                          type: number
                        p95:
                          type: number
                        p99:
                          type: number
                        zeroCount:
                          type: number
                        negativeCount:
                          type: number
                      required:
                        - p1
                        - p5
                        - p25
                        - p50
                        - p75
                        - p95
                        - p99
                        - zeroCount
                        - negativeCount
                      additionalProperties: false
                    temporal:
                      type: object
                      properties:
                        min:
                          type: string
                        max:
                          type: string
                        futureCount:
                          type: number
                      required:
                        - min
                        - max
                        - futureCount
                      additionalProperties: false
                    sensitive:
                      type: boolean
                    basis:
                      enum:
                        - full
                        - sample
                  required:
                    - name
                    - role
                    - roleEvidence
                    - nullRate
                    - distinctCount
                    - cardinalityRatio
                    - sensitive
                    - basis
                  additionalProperties: false
                  if:
                    properties:
                      sensitive:
                        const: true
                  then:
                    properties:
                      topValues:
                        maxItems: 0
              timeCoverage:
                type: object
                properties:
                  cadence:
                    type: string
                  cadenceSource:
                    enum:
                      - input
                      - inferred
                  gaps:
                    type: array
                    items:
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
                  duplicateTimestamps:
                    type: number
                  incompleteTail:
                    type: object
                    properties:
                      from:
                        type: string
                      ratioToBaseline:
                        type: number
                    required:
                      - from
                      - ratioToBaseline
                    additionalProperties: false
                required:
                  - cadence
                  - cadenceSource
                  - gaps
                  - duplicateTimestamps
                additionalProperties: false
            required:
              - datasetRef
              - manifest
              - sampling
              - grain
              - columns
            additionalProperties: false
        traps:
          type: array
          items:
            type: object
            properties:
              trapId:
                type: string
              kind:
                enum:
                  - unit-mix
                  - currency-mix
                  - timezone-dst
                  - placeholder
                  - definition-break
                  - late-arriving
                  - leakage
                  - survivorship
              dataset:
                type: string
              columns:
                type: array
                items:
                  type: string
              evidence:
                type: string
              severity:
                enum:
                  - blocks-aggregation
                  - biases-result
                  - cosmetic
              suggestedFix:
                type: string
            required:
              - trapId
              - kind
              - dataset
              - columns
              - evidence
              - severity
              - suggestedFix
            additionalProperties: false
        candidateFindings:
          type: array
          items:
            type: object
            properties:
              findingId:
                type: string
              statement:
                type: string
              numerator:
                type: number
              denominator:
                type: number
              columns:
                type: array
                items:
                  type: string
              status:
                const: exploratory
              confirmVia:
                type: array
                items:
                  type: object
                  properties:
                    skill:
                      enum:
                        - S160
                        - S161
                        - S158
                    intent:
                      type: string
                  required:
                    - skill
                    - intent
                  additionalProperties: false
            required:
              - findingId
              - statement
              - columns
              - status
              - confirmVia
            additionalProperties: false
        searchSpace:
          type: object
          properties:
            slicesExamined:
              type: number
            metricsExamined:
              type: number
            timeWindowsExamined:
              type: number
          required:
            - slicesExamined
            - metricsExamined
            - timeWindowsExamined
          additionalProperties: false
        experimentPrecheck:
          type: object
          properties:
            allocation:
              type: array
              items:
                type: object
                properties:
                  arm:
                    type: string
                  designed:
                    type: number
                  observed:
                    type: number
                  units:
                    anyOf:
                      - type: number
                      - const: <10
                required:
                  - arm
                  - designed
                  - observed
                  - units
                additionalProperties: false
            exposureCoverage:
              type: number
            preperiodBalance:
              type: array
              items:
                type: object
                properties:
                  covariate:
                    type: string
                  byArm:
                    type: object
                    additionalProperties:
                      type: number
                required:
                  - covariate
                  - byArm
                additionalProperties: false
            blindedMetricsPooled:
              type: array
              items:
                type: object
                properties:
                  metric:
                    type: string
                  pooledP50:
                    type: number
                  nullRate:
                    type: number
                required:
                  - metric
                  - pooledP50
                  - nullRate
                additionalProperties: false
            loggingGaps:
              type: array
              items:
                type: object
                properties:
                  from:
                    type: string
                  to:
                    type: string
                  arm:
                    type: string
                required:
                  - from
                  - to
                additionalProperties: false
          required:
            - allocation
            - exposureCoverage
            - preperiodBalance
            - blindedMetricsPooled
            - loggingGaps
          additionalProperties: false
        answerability:
          enum:
            - answerable
            - answerable-with-fixes
            - not-answerable
        answerabilityReasons:
          type: array
          items:
            type: string
        handoff:
          type: object
          properties:
            forS160:
              type: object
              properties:
                grain:
                  type: array
                  items:
                    type: string
                usableColumns:
                  type: array
                  items:
                    type: string
                filters:
                  type: array
                  items:
                    type: string
                trapFixes:
                  type: array
                  items:
                    type: string
              required:
                - grain
                - usableColumns
                - filters
                - trapFixes
              additionalProperties: false
            forS158:
              type: object
              properties:
                ruleDrafts:
                  type: array
                  items:
                    type: string
              required:
                - ruleDrafts
              additionalProperties: false
            forS161:
              type: object
              properties:
                searchSpace:
                  const: true
                hypotheses:
                  type: array
                  items:
                    type: string
              required:
                - searchSpace
                - hypotheses
              additionalProperties: false
          additionalProperties: false
        suppressedCells:
          type: number
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              dataset:
                type: string
              column:
                type: string
              note:
                type: string
            required:
              - dataset
              - column
              - note
            additionalProperties: false
        execution:
          type: object
          properties:
            codeSha256:
              type: string
            runtimeLockSha256:
              type: string
            startedAt:
              type: string
            finishedAt:
              type: string
          required:
            - codeSha256
            - startedAt
            - finishedAt
          additionalProperties: false
      required:
        - mode
        - domainProfile
        - profileSource
        - datasets
        - traps
        - candidateFindings
        - searchSpace
        - answerability
        - answerabilityReasons
        - handoff
        - suppressedCells
        - injectionFlags
        - execution
      additionalProperties: false
      if:
        properties:
          datasets:
            contains:
              properties:
                grain:
                  properties:
                    status:
                      not:
                        const: verified
      then:
        properties:
          answerability:
            not:
              const: answerable
          handoff:
            required:
              - forS160
            properties:
              forS160:
                properties:
                  trapFixes:
                    minItems: 1
---

# 数据探索（S157）

> Work Skill · v2 实体编号 S157 · 领域 Data
> 依据 `requirements/work-stack-v2/skills/S157-data-exploration.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个具体问题：「在正式查询和检验之前，这份数据到底长什么样、能不能回答这个问题、值得往哪几个方向查？」

## 先核实粒度，再给汇总建议

1. 用授权的数据读取和检查工具取回数据指纹、行数、采样依据、字段摘要和声明键重复统计。把工具给出的已核实摘要填入 `datasets`，并保留实际检查的 `execution` 信息。仅使用允许披露的摘要。
2. 按声明键检查粒度。重复计数是首次出现之后的行数；同一键下出现有差异的记录时用 `duplicatePattern = "measure-differs"`。不能只凭样本将粒度标为已核验。
3. 粒度被反证时，`answerability = "answerable-with-fixes"`，在 S160 交接中清空 `grain`。在 `handoff.forS160.trapFixes[0]` 记录修正规则，使用固定前缀 `Deduplicate by <declared keys>`，将括号内容替换为实际键名。然后解释只有在确定记录保留规则后才可去重，或改用匹配该粒度的主表后再聚合。金额等度量存在差异时，须先核实保留规则，避免任意丢行；可以使用订单头数据。探索性发现只用于提出后续验证方向。

## 陷阱严重度与单位混用核查

1. 区分严重度级别：`blocks-aggregation` 仅用于无法直接汇总的结构阻塞（例如声明粒度未核实或被反证）；`unit-mix` 以及 `currency-mix`、`timezone-dst`、`placeholder`、`definition-break`、`late-arriving`、`leakage`、`survivorship` 一律使用 `severity = "biases-result"`。
2. 发现 `unit-mix` 时必须保留汇总警示：将 `answerability` 设为 `"answerable-with-fixes"`，在 `suggestedFix` 与 `handoff.forS160.trapFixes` 中明确说明在聚合前先核实并统一单位（例如 `Verify units before aggregating.`）。
3. 检测 `unit-mix` 时，对度量列正值按 `floor(log10(value))` 统计数量级分箱：若两个高占比峰（各占至少 `max(2, 5%)` 正值）相隔 ≥ 3 个数量级、中间无高占比箱且合计覆盖 ≥ 80% 正值，则报告 `kind = "unit-mix"`、`severity = "biases-result"`，并在 `evidence` 中使用 `10^<低峰指数> and 10^<高峰指数>` 记法给出两个峰的数量级（如 `0.02` 与 `250` 记为 `Populated orders of magnitude 10^-2 and 10^2.`），不输出行级原文。
4. 如沙箱获准，读取授权数据后可运行包内只读脚本 `scripts/inspect-distribution-traps.mjs`，向标准输入传入 JSON `{dataset, rows}`（可选 `sensitiveColumns`、`minCellSize`），原样采用返回的 `traps`；工具不可用时按第 1–3 条生成。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S157-data-exploration.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S157-data-exploration.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、sandbox.exec、warehouse.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`data/skills/explore-data/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `K-Dense-AI/claude-scientific-skills（本地 clone 目录 `upstream/kdense`）`（`skills/exploratory-data-analysis/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S157 的行；本文件不复述矩阵。
