---
name: kpi-design
version: 1.0.3
capability_id: WX-WORK-S162
metadata:
  work:
    stableId: S162
    domain: "Data & Research"
    riskClass: low
    dependencies:
      required: []
      optional:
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
    evalSuiteId: S162
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - design-new
            - review-existing
        scope:
          enum:
            - company
            - initiative
            - process
            - financial
            - team
        objective:
          type: string
          minLength: 1
          maxLength: 2000
        reviewCadence:
          enum:
            - daily
            - weekly
            - monthly
            - quarterly
        domainPack:
          enum:
            - generic
            - operations-flow
            - quality
            - learning
            - energy-asset
            - revenue
            - support
            - esg
        existingMetrics:
          type: array
          items:
            type: object
            properties:
              metricId:
                type: string
              name:
                type: string
              currentValue:
                type: number
              unit:
                type: string
              owner:
                type: string
            required:
              - metricId
              - name
            additionalProperties: false
        metricDefinitions:
          type: array
          items:
            type: object
            properties:
              metricId:
                type: string
              definitionRef:
                type: string
              grain:
                type: string
            required:
              - metricId
              - definitionRef
              - grain
            additionalProperties: false
        owners:
          type: array
          items:
            type: object
            properties:
              ownerId:
                type: string
              label:
                type: string
            required:
              - ownerId
              - label
            additionalProperties: false
        constraints:
          type: object
          properties:
            maxKpis:
              type: integer
              minimum: 3
              maximum: 25
            mustInclude:
              type: array
              items:
                type: string
            regulatoryRegime:
              type: array
              items:
                type: string
          additionalProperties: false
        jurisdiction:
          enum:
            - CN
            - US
            - other
      required:
        - mode
        - scope
        - objective
        - reviewCadence
      additionalProperties: false
      if:
        properties:
          mode:
            const: review-existing
      then:
        required:
          - existingMetrics
        properties:
          existingMetrics:
            minItems: 1
            maxItems: 100
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - design-new
            - review-existing
        domainPack:
          enum:
            - generic
            - operations-flow
            - quality
            - learning
            - energy-asset
            - revenue
            - support
            - esg
        domainPackSource:
          enum:
            - input
            - digital-human-default
            - fallback
        decisionQuestion:
          type: string
        nodes:
          type: array
          items:
            type: object
            properties:
              kpiId:
                type: string
              name:
                type: string
              intent:
                type: string
              level:
                enum:
                  - L0
                  - L1
                  - L2
              role:
                enum:
                  - target
                  - input
                  - diagnostic
                  - guardrail
              direction:
                enum:
                  - up
                  - down
                  - band
              timing:
                enum:
                  - leading
                  - lagging
                  - coincident
              controllableBy:
                type: array
                items:
                  type: string
              owner:
                type:
                  - string
                  - 'null'
              target:
                anyOf:
                  - type: object
                    properties:
                      value:
                        type:
                          - number
                          - 'null'
                      unit:
                        type: string
                      byDate:
                        type: string
                      basis:
                        enum:
                          - historical-baseline
                          - benchmark
                          - commitment
                          - regulatory
                          - unknown
                      sourceRef:
                        type: string
                    required:
                      - value
                      - unit
                      - basis
                    additionalProperties: false
                    if:
                      properties:
                        basis:
                          const: unknown
                    then:
                      properties:
                        value:
                          type: 'null'
                    else:
                      properties:
                        value:
                          type: number
                  - type: 'null'
              thresholds:
                type: object
                properties:
                  warn:
                    type: number
                  critical:
                    type: number
                  direction:
                    enum:
                      - above
                      - below
                  minSampleSize:
                    type: number
                required:
                  - warn
                  - critical
                  - direction
                additionalProperties: false
              gamingRisk:
                type: string
              guardedBy:
                type: array
                items:
                  type: string
              definitionRef:
                type: string
            required:
              - kpiId
              - name
              - intent
              - level
              - role
              - direction
              - timing
              - controllableBy
              - owner
              - target
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    role:
                      const: guardrail
                    direction:
                      not:
                        const: band
                then:
                  properties:
                    target:
                      type: 'null'
              - if:
                  properties:
                    role:
                      enum:
                        - target
                        - input
                    target:
                      type: object
                      properties:
                        value:
                          type: number
                then:
                  required:
                    - guardedBy
                  properties:
                    guardedBy:
                      minItems: 1
          contains:
            properties:
              level:
                const: L0
              role:
                const: target
        edges:
          type: array
          items:
            type: object
            properties:
              parent:
                type: string
              child:
                type: string
              relation:
                enum:
                  - sum
                  - product
                  - ratio
                  - driver
              hypothesis:
                type: string
              evidenceRef:
                type: string
              confidence:
                enum:
                  - evidenced
                  - assumed
            required:
              - parent
              - child
              - relation
            additionalProperties: false
            if:
              properties:
                relation:
                  const: driver
            then:
              required:
                - hypothesis
        decompositionChecks:
          type: array
          items:
            type: object
            properties:
              checkId:
                type: string
              parent:
                type: string
              children:
                type: array
                items:
                  type: string
              relation:
                enum:
                  - sum
                  - product
                  - ratio
              tolerance:
                type: number
            required:
              - checkId
              - parent
              - children
              - relation
              - tolerance
            additionalProperties: false
        definitionRequests:
          type: array
          items:
            type: object
            properties:
              kpiId:
                type: string
              intent:
                type: string
              grain:
                type: string
              ambiguities:
                type: array
                items:
                  type: string
            required:
              - kpiId
              - intent
              - grain
              - ambiguities
            additionalProperties: false
        existingMetricVerdicts:
          type: array
          items:
            type: object
            properties:
              metricId:
                type: string
              verdict:
                enum:
                  - keep
                  - reframe
                  - demote-to-diagnostic
                  - drop
              reasons:
                type: array
                items:
                  enum:
                    - vanity
                    - no-owner
                    - unactionable
                    - duplicate
                    - gameable-without-guardrail
              mappedTo:
                type: string
            required:
              - metricId
              - verdict
              - reasons
            additionalProperties: false
        measurementPlan:
          type: array
          items:
            type: object
            properties:
              kpiId:
                type: string
              action:
                enum:
                  - establish-baseline
                  - instrument-event
                  - obtain-source
              periods:
                type: number
            required:
              - kpiId
              - action
            additionalProperties: false
        openQuestions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              question:
                type: string
              blocking:
                type: boolean
            required:
              - id
              - question
              - blocking
            additionalProperties: false
      required:
        - mode
        - domainPack
        - domainPackSource
        - decisionQuestion
        - nodes
        - edges
        - decompositionChecks
        - definitionRequests
        - existingMetricVerdicts
        - measurementPlan
        - openQuestions
      additionalProperties: false
---

# KPI 设计（S162）

> Work Skill · v2 实体编号 S162 · 领域 Data & Research
> 依据 `requirements/work-stack-v2/skills/S162-kpi-design.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

North Star/L1/L2 三层结构映射到 level 字段，拆解为可控输入指标与质量护栏；分解校验交给 S158 执行，本 Skill 不跑 sandbox.exec。

在 `review-existing` 中保留每个来稿的 `metricId`。只把能追溯目标、可行动且归属明确的 KPI 留在树上；累计量需分别核查是否只增不减和是否缺负责人，理由可同时包括 `vanity` 与 `no-owner`。如果累计注册可以通过时间窗口或有效转化口径重述为可行动指标，判 `reframe` 并补列责任人缺口。只有缺乏可重述的决策用途时才判 `drop`。流量或浏览量仅用于诊断时标 `demote-to-diagnostic`。只有指标确实映射到保留节点时才填 `mappedTo`，否则省略字段。只有证据支持驱动关系时才添加边。 在 `review-existing` 中，不重建指标树。若必须给出根节点，从已有指标中选择与本次决策周期匹配、可观察且有负责人承担的结果指标，沿用它原有的 `metricId` 作为 `kpiId`。树只保留一个 L0 目标；有负责人的节点在 `controllableBy` 中须含该负责人。未证实驱动关系的非守门指标留在评审结果中，暂不放进树。每个树节点应有已核查的 `definitionRef` 或恰一条 `definitionRequests`，缺少真实基线的目标写 `basis=unknown` 并加入 `establish-baseline` 测量计划。

## 输出引用校验

先确定最终的 `nodes`，再添加引用。每个 `guardedBy` ID 必须是另一个实际输出节点，且其 `role: guardrail`。目标值未知且没有证据支持护栏时，省略 `guardedBy`，在 `openQuestions` 记录待核实的护栏。已量化的目标或输入 KPI 仍须有实际护栏节点。

最后逐项检查 `mappedTo`、`definitionRequests[].kpiId` 和 `measurementPlan[].kpiId` 均能在最终 `nodes[].kpiId` 找到。仅进入评审的指标保留在 `existingMetricVerdicts`，省略 `mappedTo`，其待补口径或负责人写入 `openQuestions`。如果最后只保留一个 L0 KPI，定义请求和测量计划也只引用该节点。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S162-kpi-design.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S162-kpi-design.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read
- 完整依赖与授权边界见实体文档对应章节。
