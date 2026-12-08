---
name: trend-analysis
version: 1.0.2
capability_id: WX-WORK-S168
metadata:
  work:
    stableId: S168
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - sandbox.exec
        - warehouse.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/statistical-analysis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/statsmodels/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S168
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - metric-series
            - signal-series
        question:
          type: string
          maxLength: 500
        series:
          type: array
          items:
            type: object
            properties:
              seriesId:
                type: string
              label:
                type: string
              source:
                type: object
                properties:
                  kind:
                    enum:
                      - file
                      - snapshot
                  fileId:
                    type: string
                  snapshotId:
                    type: string
                  column:
                    type: string
                  timeColumn:
                    type: string
                required:
                  - kind
                  - column
                  - timeColumn
                additionalProperties: false
              measure:
                type: object
                properties:
                  unit:
                    type: string
                  aggregation:
                    enum:
                      - sum
                      - mean
                      - last
                      - rate
                  frequency:
                    enum:
                      - D
                      - W
                      - M
                      - Q
                      - Y
                  timezone:
                    type: string
                required:
                  - unit
                  - aggregation
                  - frequency
                  - timezone
                additionalProperties: false
              groupKey:
                type: string
            required:
              - seriesId
              - label
              - source
              - measure
            additionalProperties: false
          minItems: 1
          maxItems: 50
        signals:
          type: object
          properties:
            items:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  sourceId:
                    type: string
                  occurredAt:
                    type: string
                  matched:
                    type: boolean
                required:
                  - itemId
                  - sourceId
                  - occurredAt
                  - matched
                additionalProperties: false
              maxItems: 20000
            denominatorPerPeriod:
              type: array
              items:
                type: object
                properties:
                  period:
                    type: string
                  total:
                    type: number
                required:
                  - period
                  - total
                additionalProperties: false
            periodGrain:
              enum:
                - W
                - M
                - Q
          required:
            - items
            - periodGrain
          additionalProperties: false
        knownBreaks:
          type: array
          items:
            type: object
            properties:
              seriesId:
                type: string
              at:
                type: string
              kind:
                enum:
                  - definition-change
                  - market-rule-change
                  - boundary-change
              evidenceRef:
                type: string
            required:
              - at
              - kind
              - evidenceRef
            additionalProperties: false
        eventMarkers:
          type: array
          items:
            type: object
            properties:
              at:
                type: string
              label:
                type: string
              evidenceRef:
                type: string
            required:
              - at
              - label
            additionalProperties: false
        domainProfile:
          enum:
            - general
            - real-estate
            - energy
        jurisdiction:
          enum:
            - CN
            - US
            - other
        window:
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
        alpha:
          type: number
          minimum: 0.01
          maximum: 0.1
      required:
        - mode
        - question
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: metric-series
          then:
            required:
              - series
            not:
              required:
                - signals
        - if:
            properties:
              mode:
                const: signal-series
          then:
            required:
              - signals
            not:
              required:
                - series
    outputSchema:
      type: object
      properties:
        question:
          type: string
        mode:
          enum:
            - metric-series
            - signal-series
        domainProfile:
          enum:
            - general
            - real-estate
            - energy
        profileSource:
          enum:
            - input
            - digital-human-default
            - fallback
        series:
          type: array
          items:
            type: object
            properties:
              seriesId:
                type: string
              observations:
                type: object
                properties:
                  count:
                    type: number
                  missingRate:
                    type: number
                    minimum: 0
                    maximum: 1
                  from:
                    type: string
                  to:
                    type: string
                required:
                  - count
                  - missingRate
                  - from
                  - to
                additionalProperties: false
              calendarAdjustments:
                type: array
                items:
                  type: object
                  properties:
                    rule:
                      type: string
                    affectedPeriods:
                      type: number
                  required:
                    - rule
                    - affectedPeriods
                  additionalProperties: false
              definitionBreaks:
                type: array
                items:
                  type: object
                  properties:
                    at:
                      type: string
                    kind:
                      type: string
                    evidenceRef:
                      type: string
                  required:
                    - at
                    - kind
                    - evidenceRef
                  additionalProperties: false
              seasonalMethod:
                enum:
                  - stl
                  - classical-ma
                  - yoy-only
                  - none
              seasonalVarianceShare:
                type: number
                minimum: 0
                maximum: 1
              trendTest:
                anyOf:
                  - type: object
                    properties:
                      method:
                        const: mann-kendall
                      statisticS:
                        type: number
                      pValue:
                        type: number
                        minimum: 0
                        maximum: 1
                      autocorrelationAdjusted:
                        type: boolean
                      pValueMethod:
                        enum:
                          - normal-approx
                          - block-bootstrap
                    required:
                      - method
                      - statisticS
                      - pValue
                      - autocorrelationAdjusted
                      - pValueMethod
                    additionalProperties: false
                  - type: object
                    properties:
                      notRun:
                        enum:
                          - insufficient-length
                          - too-many-missing
                          - capability-denied
                    required:
                      - notRun
                    additionalProperties: false
              slope:
                type: object
                properties:
                  perPeriod:
                    type: number
                  ci95:
                    type: array
                    items:
                      - type: number
                      - type: number
                    minItems: 2
                    maxItems: 2
                  relativeOverSpan:
                    type: number
                  unit:
                    type: string
                required:
                  - perPeriod
                  - ci95
                  - relativeOverSpan
                  - unit
                additionalProperties: false
              changePoints:
                type: array
                items:
                  type: object
                  properties:
                    at:
                      type: string
                    direction:
                      enum:
                        - up
                        - down
                        - level-shift
                    attribution:
                      anyOf:
                        - type: object
                          properties:
                            kind:
                              const: explained-by
                            ref:
                              type: string
                          required:
                            - kind
                            - ref
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              const: unexplained
                          required:
                            - kind
                          additionalProperties: false
                  required:
                    - at
                    - direction
                    - attribution
                  additionalProperties: false
              recentSegment:
                type: object
                properties:
                  from:
                    type: string
                  slopeCi95:
                    type: array
                    items:
                      - type: number
                      - type: number
                    minItems: 2
                    maxItems: 2
                  periods:
                    type: number
                required:
                  - from
                  - slopeCi95
                  - periods
                additionalProperties: false
              persistence:
                enum:
                  - sustained
                  - emerging
                  - reversing
                  - no-trend
                  - indeterminate
              allowedAssertion:
                enum:
                  - state
                  - likely
                  - state-no-trend
                  - omit
              reasons:
                type: array
                items:
                  type: string
                minItems: 1
            required:
              - seriesId
              - observations
              - calendarAdjustments
              - definitionBreaks
              - seasonalMethod
              - trendTest
              - changePoints
              - persistence
              - allowedAssertion
              - reasons
            additionalProperties: false
            if:
              properties:
                persistence:
                  const: sustained
            then:
              required:
                - recentSegment
              properties:
                trendTest:
                  required:
                    - method
        group:
          type: object
          properties:
            groupKey:
              type: string
            distribution:
              type: object
              properties:
                sustained:
                  type: number
                emerging:
                  type: number
                reversing:
                  type: number
                no-trend:
                  type: number
                indeterminate:
                  type: number
              required:
                - sustained
                - emerging
                - reversing
                - no-trend
                - indeterminate
              additionalProperties: false
            aggregateDirection:
              enum:
                - up
                - down
                - flat
            compositionDriven:
              type: boolean
          required:
            - groupKey
            - distribution
            - aggregateDirection
            - compositionDriven
          additionalProperties: false
        signalNormalization:
          type: object
          properties:
            normalized:
              type: boolean
            denominatorSource:
              enum:
                - input
                - missing
          required:
            - normalized
            - denominatorSource
          additionalProperties: false
        handoffToVisualization:
          type: array
          items:
            type: object
            properties:
              seriesId:
                type: string
              segments:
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
              annotations:
                type: array
                items:
                  type: object
                  properties:
                    at:
                      type: string
                    text:
                      type: string
                  required:
                    - at
                    - text
                  additionalProperties: false
            required:
              - seriesId
              - segments
              - annotations
            additionalProperties: false
        warnings:
          type: array
          items:
            type: string
      required:
        - question
        - mode
        - domainProfile
        - profileSource
        - series
        - handoffToVisualization
        - warnings
      additionalProperties: false
      if:
        required:
          - signalNormalization
        properties:
          mode:
            const: signal-series
          signalNormalization:
            properties:
              denominatorSource:
                const: missing
      then:
        properties:
          series:
            items:
              properties:
                persistence:
                  const: indeterminate
---

# 趋势分析（S168）

> Work Skill · v2 实体编号 S168 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S168-trend-analysis.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个问题：「这条时间序列（或这组带日期的信号）在去掉日历、季节和口径变化之后，是否存在一个真实、持续的方向性变化？从什么时候开始、多大、有多确定、最多能说到什么程度？」

## 用调整后的序列判断方向

1. 先核验时间粒度、缺口和定义断点，再使用授权执行器做季节处理。保留执行器返回的 `seasonalMethod`、检验结果与 `slope.ci95`。若执行器采用经典移动平均分解，输出 `seasonalMethod = "classical-ma"`。
2. 在数据足够、可比、未发现可支持的方向反转时，若调整后的趋势检验 p 值不低于显著性水平（默认 0.05），且最近观测段的斜率区间包含 0，设 `persistence = "no-trend"`、`allowedAssertion = "state-no-trend"`。说明观测值没有支持方向性变化，并保留报告中的斜率区间。数据不足或无法计算时用 `indeterminate`。
3. 图表交接仅涵盖已观测的时间段及有证据的断点或标注。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S168-trend-analysis.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S168-trend-analysis.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、sandbox.exec、warehouse.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`data/skills/statistical-analysis/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `K-Dense-AI/claude-scientific-skills`（`skills/statsmodels/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S168 的行；本文件不复述矩阵。
