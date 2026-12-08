---
name: metrics-review
version: 1.0.4
capability_id: WX-WORK-S072
metadata:
  work:
    stableId: S072
    domain: "Product & Design"
    riskClass: low
    dependencies:
      required:
        - sandbox.exec
      optional:
        - data.read
        - knowledge.read
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/metrics-review/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/north-star-metrics/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S072
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - periodic
            - experiment-metric-audit
            - outcome-review
        window:
          type: object
          properties:
            current:
              type: object
              properties:
                start:
                  type: string
                end:
                  type: string
              required:
                - start
                - end
              additionalProperties: false
            grain:
              enum:
                - day
                - week
                - month
            comparison:
              type: object
              properties:
                start:
                  type: string
                end:
                  type: string
              required:
                - start
                - end
              additionalProperties: false
          required:
            - current
            - grain
          additionalProperties: false
        metrics:
          type: array
          items:
            type: object
            properties:
              metricId:
                type: string
              kpiRef:
                type: object
                properties:
                  skill:
                    const: S162
                  kpiId:
                    type: string
                required:
                  - skill
                  - kpiId
                additionalProperties: false
              definitionRef:
                type: object
                properties:
                  skill:
                    const: S166
                  definitionId:
                    type: string
                  version:
                    type: number
                required:
                  - skill
                  - definitionId
                  - version
                additionalProperties: false
              activationDefinitionRef:
                type: object
                properties:
                  skill:
                    const: S074
                  definitionId:
                    type: string
                required:
                  - skill
                  - definitionId
                additionalProperties: false
              aggregation:
                enum:
                  - ratio
                  - mean
                  - count
                  - cumulative
              series:
                type: array
                items:
                  type: object
                  properties:
                    periodStart:
                      type: string
                    value:
                      type: number
                    numerator:
                      type: number
                    denominator:
                      type: number
                    segment:
                      type: object
                      additionalProperties:
                        type: string
                  required:
                    - periodStart
                    - value
                  additionalProperties: false
              dataSourceRef:
                type: object
                properties:
                  kind:
                    enum:
                      - report
                      - query
                  id:
                    type: string
                required:
                  - kind
                  - id
                additionalProperties: false
              experimentRole:
                enum:
                  - primary
                  - guardrail
              randomizationUnit:
                type: string
            required:
              - metricId
              - aggregation
            additionalProperties: false
            oneOf:
              - required:
                  - series
              - required:
                  - dataSourceRef
            not:
              required:
                - definitionRef
                - activationDefinitionRef
          minItems: 1
          maxItems: 25
        segmentDimensions:
          type: array
          items:
            type: string
          maxItems: 3
        eventLog:
          type: array
          items:
            type: object
            properties:
              eventId:
                type: string
              at:
                type: string
              kind:
                enum:
                  - release
                  - incident
                  - campaign
                  - definition-change
                  - holiday
                  - other
              scope:
                type: object
                additionalProperties:
                  type: string
              sourceRef:
                type: string
            required:
              - eventId
              - at
              - kind
            additionalProperties: false
        roadmapItems:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
              roadmapRef:
                type: object
                properties:
                  skill:
                    const: S069
                  artifactId:
                    type: string
                required:
                  - skill
                  - artifactId
                additionalProperties: false
              expectedMetricId:
                type: string
              expectedDirection:
                enum:
                  - up
                  - down
              launchedAt:
                type: string
              experimentResultRef:
                type: object
                properties:
                  skill:
                    const: S161
                  reportId:
                    type: string
                required:
                  - skill
                  - reportId
                additionalProperties: false
            required:
              - itemId
              - expectedMetricId
              - expectedDirection
              - launchedAt
            additionalProperties: false
        params:
          type: object
          properties:
            baselinePeriods:
              type: number
              minimum: 6
              maximum: 52
            k:
              type: number
              minimum: 2
              maximum: 5
            minDenominator:
              type: number
            maxMissingRatio:
              type: number
            freshnessSlaHours:
              type: number
            eventWindowDays:
              type: number
          additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
        market:
          enum:
            - CN
            - US
            - global
      required:
        - mode
        - window
        - metrics
        - locale
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: outcome-review
          then:
            required:
              - roadmapItems
            properties:
              roadmapItems:
                minItems: 1
        - if:
            properties:
              mode:
                const: experiment-metric-audit
          then:
            properties:
              metrics:
                contains:
                  required:
                    - experimentRole
                  properties:
                    experimentRole:
                      const: primary
                items:
                  required:
                    - experimentRole
                    - randomizationUnit
    outputSchema:
      anyOf:
        - type: object
          properties:
            errorCode:
              const: NO_EVALUABLE_METRIC
            reportId:
              type: string
            reportVersion:
              type: number
            reportDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            mode:
              enum:
                - periodic
                - experiment-metric-audit
                - outcome-review
            window:
              type: object
              properties:
                current:
                  type: object
                  properties:
                    start:
                      type: string
                    end:
                      type: string
                  required:
                    - start
                    - end
                  additionalProperties: false
                comparison:
                  type: object
                  properties:
                    start:
                      type: string
                    end:
                      type: string
                  required:
                    - start
                    - end
                  additionalProperties: false
                grain:
                  enum:
                    - day
                    - week
                    - month
              required:
                - current
                - comparison
                - grain
              additionalProperties: false
            headline:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  sentence:
                    type: string
                required:
                  - metricId
                  - sentence
                additionalProperties: false
              maxItems: 5
            verdicts:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  level:
                    enum:
                      - L0
                      - L1
                      - L2
                  definition:
                    type: object
                    properties:
                      ref:
                        type:
                          - string
                          - 'null'
                      version:
                        type:
                          - number
                          - 'null'
                      source:
                        enum:
                          - S166
                          - S074
                          - caller-declared
                          - none
                    required:
                      - ref
                      - version
                      - source
                    additionalProperties: false
                  verdict:
                    enum:
                      - healthy
                      - watch
                      - concern
                      - incomparable
                      - untrusted
                  reasons:
                    type: array
                    items:
                      enum:
                        - no-definition
                        - definition-changed
                        - stale
                        - incomplete
                        - out-of-band-bad
                        - out-of-band-good
                        - wow-yoy-conflict
                        - below-threshold
                        - simpson
                        - vanity-risk
                  current:
                    type:
                      - number
                      - 'null'
                  comparisonWoW:
                    type:
                      - number
                      - 'null'
                  comparisonYoY:
                    type:
                      - number
                      - 'null'
                  target:
                    type:
                      - number
                      - 'null'
                  notes:
                    type: array
                    items: {type: string}
                  missingDates:
                    type: array
                    items: {type: string}
                  definitionChangedAt:
                    type: array
                    items: {type: string}
                  comparisonAlignment:
                    enum: [lunar, calendar, not-available]
                  movement:
                    enum:
                      - up
                      - down
                      - flat
                      - no-baseline
                      - insufficient-sample
                      - not-evaluated
                  noiseBand:
                    type: object
                    properties:
                      low:
                        type: number
                      high:
                        type: number
                      periods:
                        type: number
                      k:
                        type: number
                    required:
                      - low
                      - high
                      - periods
                      - k
                    additionalProperties: false
                  decomposition: &decompositionSchema
                    type: object
                    properties:
                      dimension:
                        type: string
                      primaryDriver:
                        enum:
                          - rate
                          - mix-shift
                          - mixed
                      segments:
                        type: array
                        items:
                          type: object
                          properties:
                            key:
                              type: string
                            rateContribution:
                              type: number
                            mixContribution:
                              type: number
                          required:
                            - key
                            - rateContribution
                            - mixContribution
                          additionalProperties: false
                      simpsonFlag:
                        type: boolean
                      ecosystemTension:
                        type: string
                    required:
                      - dimension
                      - primaryDriver
                      - segments
                      - simpsonFlag
                    additionalProperties: false
                  additionalDecompositions:
                    type: array
                    maxItems: 2
                    items: *decompositionSchema
                  explanation:
                    anyOf:
                      - type: object
                        properties:
                          kind:
                            const: temporally-associated
                          eventIds:
                            type: array
                            items:
                              type: string
                          sources:
                            type: array
                            items:
                              type: object
                              properties:
                                eventId: {type: string}
                                sourceRef: {type: string}
                              required: [eventId, sourceRef]
                              additionalProperties: false
                          text:
                            type: string
                        required:
                          - kind
                          - eventIds
                          - sources
                          - text
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            const: unexplained
                        required:
                          - kind
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            const: not-needed
                        required:
                          - kind
                        additionalProperties: false
                  confidence:
                    enum:
                      - high
                      - medium
                      - low
                  dataSource:
                    enum:
                      - server-data
                      - caller-declared
                required:
                  - metricId
                  - definition
                  - verdict
                  - reasons
                  - current
                  - comparisonWoW
                  - comparisonYoY
                  - target
                  - movement
                  - explanation
                  - confidence
                  - dataSource
                additionalProperties: false
                allOf:
                  - if:
                      properties:
                        verdict:
                          enum:
                            - untrusted
                            - incomparable
                    then:
                      properties:
                        movement:
                          const: not-evaluated
                        explanation:
                          properties:
                            kind:
                              const: not-needed
                  - if:
                      anyOf:
                        - properties:
                            dataSource:
                              const: caller-declared
                        - properties:
                            definition:
                              properties:
                                source:
                                  enum:
                                    - caller-declared
                                    - none
                    then:
                      properties:
                        confidence:
                          const: low
            outcomeReviews:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  metricId:
                    type: string
                  result:
                    enum:
                      - moved-as-expected
                      - no-detectable-change
                      - moved-opposite
                      - not-measurable
                  basis:
                    enum:
                      - noise-band
                      - experiment-result
                  experimentResultRef:
                    type: string
                required:
                  - itemId
                  - metricId
                  - result
                  - basis
                additionalProperties: false
            experimentReadiness:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  role:
                    enum:
                      - primary
                      - guardrail
                  experimentReady:
                    type: boolean
                  baseline:
                    type:
                      - number
                      - 'null'
                  sd:
                    type: number
                  baselineSource:
                    enum:
                      - server-data
                      - caller-declared
                  unitMismatch:
                    type: object
                    properties:
                      metricUnit:
                        type: string
                      randomizationUnit:
                        type: string
                    required:
                      - metricUnit
                      - randomizationUnit
                    additionalProperties: false
                  blockers:
                    type: array
                    items:
                      type: string
                required:
                  - metricId
                  - role
                  - experimentReady
                  - baseline
                  - baselineSource
                  - blockers
                additionalProperties: false
                if:
                  required:
                    - unitMismatch
                then:
                  properties:
                    experimentReady:
                      const: false
            openQuestions:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  metricId:
                    type: string
                  question:
                    type: string
                required:
                  - id
                  - metricId
                  - question
                additionalProperties: false
            recommendedChecks:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  action:
                    enum:
                      - investigate-segment
                      - verify-instrumentation
                      - request-definition-fix
                      - run-experiment
                      - escalate-to-owner
                  detail:
                    type: string
                required:
                  - metricId
                  - action
                  - detail
                additionalProperties: false
            computeReceipt:
              type: object
              properties:
                script:
                  const: noise-band.mjs
                scriptVersion:
                  type: string
                inputDigest:
                  type: string
              required:
                - script
                - scriptVersion
                - inputDigest
              additionalProperties: false
          required:
            - reportId
            - reportVersion
            - reportDigest
            - mode
            - window
            - headline
            - verdicts
            - openQuestions
            - recommendedChecks
            - computeReceipt
          additionalProperties: false
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, REF_NOT_FOUND, DATA_ACCESS_DENIED, OUTPUT_INVARIANT_VIOLATION]
                path:
                  type: string
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 指标复盘（S072）

> Work Skill · v2 实体编号 S072 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S072-metrics-review.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

当前值/对比期/对目标/变化速率/异常五项 + 分群拆解，判断变化是否超出噪声带；调用方粘贴的数字一律标 caller-declared。

比较前先读取指标引用的授权定义版本及其变更历史。若历史显示口径在当前或对比窗口内变更，立即将该指标的 `verdict` 定为 `incomparable`、`movement` 定为 `not-evaluated`，在 `reasons` 中写 `definition-changed`，将匹配的变更时间逐项填入 `definitionChangedAt`。该指标不得进入 `headline`；在 `recommendedChecks` 中为它填写 `request-definition-fix`。调用方事件日志只提供线索，口径变更结论以已读取的定义历史为准。

若授权数据缺少当前窗口末尾的周期，指标仍是有效输入。把缺失周期列入 `missingDates`，标记 `untrusted` 和 `stale`，保持 `movement: not-evaluated` 并排除在 `headline` 之外。

使用包内的 `scripts/noise-band.mjs` 通过已授权沙盒计算。用 `node /skills/metrics-review/scripts/noise-band.mjs band <JSON 输入文件>` 传入 `{"values":[...],"k":3}`，不足六期时返回空噪声带。按输入和已读取证据构建确定性计算输入，用相同脚本的 `digest` 子命令生成 `computeReceipt.inputDigest`。报告的窗口、证据和计算回执先写入，再用 `digest` 对不含 `reportDigest` 的完整报告计算 SHA-256。将回执绑定到真正运行的脚本版本，缺少计算结果时返回约定的结构化错误。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S072-metrics-review.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S072-metrics-review.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：sandbox.exec
- optional：data.read, knowledge.read
- 完整依赖与授权边界见实体文档对应章节。
