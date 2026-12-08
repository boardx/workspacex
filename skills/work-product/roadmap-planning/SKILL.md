---
name: roadmap-planning
version: 1.0.3
capability_id: WX-WORK-S069
metadata:
  work:
    stableId: S069
    domain: "Product"
    riskClass: low
    dependencies:
      required:
        - calendar.read
      optional:
        - knowledge.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/roadmap-update/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/roadmap-prioritization/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S069
    inputSchema:
      type: object
      properties:
        purpose:
          enum:
            - plan
            - health-check
        mode:
          enum:
            - create
            - revise
        productScopeId:
          type: string
        previousPlanRef:
          type: object
          properties:
            skill:
              const: S069
            planId:
              type: string
            version:
              type: number
          required:
            - skill
            - planId
            - version
          additionalProperties: false
        horizonConfig:
          type: object
          properties:
            nowEnd:
              type: string
            nextEnd:
              type: string
            laterEnd:
              type: string
          required:
            - nowEnd
            - nextEnd
            - laterEnd
          additionalProperties: false
        calendar:
          enum:
            - CN-mainland
            - US-federal
            - custom
        outcomes:
          type: array
          items:
            type: object
            properties:
              outcomeId:
                type: string
              statement:
                type: string
              metricRef:
                type: string
              targetValue:
                type: number
            required:
              - outcomeId
              - statement
              - metricRef
            additionalProperties: false
          minItems: 1
          maxItems: 10
        initiatives:
          type: array
          items:
            type: object
            properties:
              initiativeId:
                type: string
              title:
                type: string
                maxLength: 60
              kind:
                enum:
                  - bet
                  - incremental
                  - foundation
              bucket:
                enum:
                  - feature
                  - health
              estimate:
                anyOf:
                  - type: object
                    properties:
                      personWeeks:
                        type: number
                      confidence:
                        enum:
                          - high
                          - medium
                          - low
                    required:
                      - personWeeks
                      - confidence
                    additionalProperties: false
                  - type: object
                    properties:
                      appetiteWeeks:
                        type: number
                    required:
                      - appetiteWeeks
                    additionalProperties: false
              outcomeId:
                type: string
              requestedBy:
                type: array
                items:
                  type: string
              hardDeadline:
                type: object
                properties:
                  date:
                    type: string
                  source:
                    enum:
                      - contract
                      - regulation
                      - launch-event
                required:
                  - date
                  - source
                additionalProperties: false
              announced:
                type: boolean
            required:
              - initiativeId
              - title
              - kind
              - bucket
              - estimate
            additionalProperties: false
          minItems: 1
          maxItems: 80
        rankingRef:
          type: object
          properties:
            skill:
              const: S068
            rankingId:
              type: string
          required:
            - skill
            - rankingId
          additionalProperties: false
        dependencies:
          type: array
          items:
            type: object
            properties:
              from:
                type: string
              to:
                type: string
              type:
                enum:
                  - technical
                  - team
                  - external
                  - knowledge
                  - sequential
              ownerPrincipalId:
                type: string
              needBy:
                type: string
              dependencyAcknowledged:
                type: boolean
            required:
              - from
              - to
              - type
            additionalProperties: false
        capacity:
          type: object
          properties:
            teams:
              type: array
              items:
                type: object
                properties:
                  teamId:
                    type: string
                  headcount:
                    type: number
                  knownOverheadDays:
                    type: number
                  ptoDays:
                    type: number
                required:
                  - teamId
                  - headcount
                additionalProperties: false
            plannedWorkRatio:
              type: number
              minimum: 0.4
              maximum: 0.9
            allocation:
              type: object
              properties:
                feature:
                  type: number
                health:
                  type: number
                buffer:
                  type: number
                  minimum: 0.05
              required:
                - feature
                - health
                - buffer
              additionalProperties: false
          required:
            - teams
          additionalProperties: false
        evidenceRefs:
          type: array
          items:
            type: object
            properties:
              skill:
                enum:
                  - S155
                  - S008
                  - S072
                  - S009
              artifactId:
                type: string
              itemId:
                type: string
            required:
              - skill
              - artifactId
            additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
      required:
        - purpose
        - mode
        - productScopeId
        - calendar
        - outcomes
        - initiatives
        - capacity
        - locale
      additionalProperties: false
    outputSchema:
      anyOf:
        - type: object
          properties:
            planId:
              type: string
            version:
              type: number
            productScopeId:
              type: string
            asOf:
              type: string
            calendar:
              enum:
                - CN-mainland
                - US-federal
                - custom
            horizons:
              type: object
              properties:
                now:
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
                next:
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
                later:
                  type: object
                  properties:
                    start:
                      type: string
                  required:
                    - start
                  additionalProperties: false
              required:
                - now
                - next
                - later
              additionalProperties: false
            capacityLedger:
              type: object
              properties:
                source:
                  const: caller-declared
                workingDays:
                  type: integer
                netCapacityPersonWeeks:
                  type: number
                plannedWorkRatio:
                  type: number
                buckets:
                  type: object
                  properties:
                    feature:
                      type: number
                    health:
                      type: number
                    buffer:
                      type: number
                  required:
                    - feature
                    - health
                    - buffer
                  additionalProperties: false
                nowLoad:
                  type: number
                  maximum: 1
                loadWarning:
                  const: tight
                mix:
                  type: object
                  properties:
                    bet:
                      type: number
                    incremental:
                      type: number
                    foundation:
                      type: number
                  required:
                    - bet
                    - incremental
                    - foundation
                  additionalProperties: false
              required:
                - netCapacityPersonWeeks
                - plannedWorkRatio
                - buckets
                - nowLoad
                - mix
              additionalProperties: false
            items:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  initiativeId:
                    type: string
                  title:
                    type: string
                  themeOutcomeId:
                    type:
                      - string
                      - 'null'
                  horizon:
                    enum:
                      - now
                      - next
                      - later
                  commitment:
                    enum:
                      - committed
                      - planned
                      - directional
                  targetWindow:
                    type: string
                  outcomeLink:
                    enum:
                      - anchored
                      - unanchored
                  expectedOutcome:
                    type: object
                    properties:
                      metricRef:
                        type: string
                      definitionVersion:
                        type: string
                      direction:
                        enum:
                          - up
                          - down
                      targetValue:
                        type: number
                      targetSetAt:
                        type: string
                      reviewAfter:
                        type: string
                    required:
                      - metricRef
                      - definitionVersion
                      - direction
                      - targetValue
                      - targetSetAt
                      - reviewAfter
                    additionalProperties: false
                  rank:
                    type:
                      - number
                      - 'null'
                  rankOverride:
                    type: object
                    properties:
                      reason:
                        enum:
                          - capacity
                          - dependency
                          - hard-deadline
                          - appetite
                      note:
                        type: string
                    required:
                      - reason
                      - note
                    additionalProperties: false
                  scopeCut:
                    type: string
                  appetiteWeeks:
                    type: number
                  dependsOn:
                    type: array
                    items:
                      type: string
                  evidenceRefs:
                    type: array
                    items:
                      type: object
                      properties:
                        skill:
                          enum:
                            - S155
                            - S008
                            - S072
                            - S009
                        artifactId:
                          type: string
                        itemId:
                          type: string
                      required:
                        - skill
                        - artifactId
                      additionalProperties: false
                required:
                  - itemId
                  - initiativeId
                  - title
                  - themeOutcomeId
                  - horizon
                  - commitment
                  - outcomeLink
                  - rank
                  - dependsOn
                  - evidenceRefs
                additionalProperties: false
                allOf:
                  - if:
                      properties:
                        horizon:
                          const: later
                    then:
                      not:
                        required:
                          - targetWindow
                      properties:
                        commitment:
                          const: directional
                  - if:
                      properties:
                        horizon:
                          const: next
                    then:
                      properties:
                        commitment:
                          not:
                            const: committed
                  - if:
                      properties:
                        commitment:
                          const: committed
                    then:
                      required:
                        - expectedOutcome
            notDoing:
              type: array
              items:
                type: object
                properties:
                  initiativeId:
                    type: string
                  reason:
                    enum:
                      - capacity
                      - unanchored
                      - evidence-against
                      - strategy
                  note:
                    type: string
                required:
                  - initiativeId
                  - reason
                  - note
                additionalProperties: false
            adjustments:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  rule:
                    enum:
                      - B3
                      - B4
                      - C3
                  from:
                    type: string
                  to:
                    type: string
                required:
                  - itemId
                  - rule
                  - from
                  - to
                additionalProperties: false
            changeLog:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  change:
                    enum:
                      - added
                      - removed
                      - horizon-moved
                      - commitment-changed
                      - scope-cut
                      - target-window-moved
                  trigger:
                    enum:
                      - strategy
                      - evidence
                      - estimate
                      - dependency-slip
                      - capacity-change
                      - competitive
                      - outcome-review
                  evidenceRefs:
                    type: array
                    items:
                      type: object
                      properties:
                        skill:
                          enum:
                            - S155
                            - S008
                            - S072
                            - S009
                        artifactId:
                          type: string
                        itemId:
                          type: string
                      required:
                        - skill
                        - artifactId
                      additionalProperties: false
                  decidedBy:
                    type: string
                  affectedStakeholders:
                    type: array
                    items:
                      type: string
                required:
                  - itemId
                  - change
                  - trigger
                  - evidenceRefs
                  - affectedStakeholders
                additionalProperties: false
                if:
                  properties:
                    evidenceRefs:
                      maxItems: 0
                then:
                  required:
                    - decidedBy
                  properties:
                    trigger:
                      const: strategy
            churnNow:
              type:
                - number
                - 'null'
            whiplashFlag:
              type: boolean
            healthObservations:
              type: array
              items:
                type: object
                properties:
                  code:
                    enum:
                      - NO_BETS
                      - NO_FOUNDATION
                      - OVERLOAD
                      - WHIPLASH
                      - UNANCHORED_SHARE
                  detail:
                    type: string
                required:
                  - code
                  - detail
                additionalProperties: false
            views:
              type: array
              items:
                type: object
                properties:
                  audience:
                    enum:
                      - internal-detailed
                      - external-safe
                  itemIds:
                    type: array
                    items:
                      type: string
                  disclaimer:
                    type: string
                required:
                  - audience
                  - itemIds
                additionalProperties: false
            inputDigest:
              type: string
              pattern: ^[a-f0-9]{64}$
            status:
              const: draft
          required:
            - planId
            - version
            - productScopeId
            - asOf
            - calendar
            - horizons
            - capacityLedger
            - items
            - notDoing
            - adjustments
            - changeLog
            - churnNow
            - whiplashFlag
            - healthObservations
            - views
            - status
          additionalProperties: false
        - type: object
          properties:
            capacityLedger:
              type: object
              properties:
                source:
                  const: caller-declared
                workingDays:
                  type: integer
                netCapacityPersonWeeks:
                  type: number
                plannedWorkRatio:
                  type: number
                buckets:
                  type: object
                  properties:
                    feature:
                      type: number
                    health:
                      type: number
                    buffer:
                      type: number
                  required:
                    - feature
                    - health
                    - buffer
                  additionalProperties: false
                nowLoad:
                  type: number
                loadWarning:
                  const: tight
                mix:
                  type: object
                  properties:
                    bet:
                      type: number
                    incremental:
                      type: number
                    foundation:
                      type: number
                  required:
                    - bet
                    - incremental
                    - foundation
                  additionalProperties: false
              required:
                - netCapacityPersonWeeks
                - plannedWorkRatio
                - buckets
                - nowLoad
                - mix
              additionalProperties: false
            churnNow:
              type:
                - number
                - 'null'
            whiplashFlag:
              type: boolean
            healthObservations:
              type: array
              items:
                type: object
                properties:
                  code:
                    enum:
                      - NO_BETS
                      - NO_FOUNDATION
                      - OVERLOAD
                      - WHIPLASH
                      - UNANCHORED_SHARE
                  detail:
                    type: string
                required:
                  - code
                  - detail
                additionalProperties: false
          required:
            - capacityLedger
            - churnNow
            - whiplashFlag
            - healthObservations
          additionalProperties: false
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, PREVIOUS_PLAN_REQUIRED, PREVIOUS_PLAN_NOT_FOUND, RANKING_MISSING, RANKING_NOT_FOUND, DEPENDENCY_CYCLE, HORIZON_CONFIG_INVALID, CAPACITY_INVALID, CALENDAR_UNRESOLVED, INVARIANT_VIOLATION]
                cycle:
                  type: array
                  items:
                    type: string
                  minItems: 1
                invariant:
                  type: integer
                hint:
                  type: string
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 路线图规划（S069）

> Work Skill · v2 实体编号 S069 · 领域 Product
> 依据 `requirements/work-stack-v2/skills/S069-roadmap-planning.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

Now/Next/Later 三段置信度、五类依赖分类与容量扣减；超容量就砍范围，不假设人能多干；不做打分（归 S068）。

先读取运行日期、Now 窗口、指定日历和 S068 排序。按实际工作日计算团队人日，扣掉请假和已知开销，再乘计划工作比例并按五个工作日折为人周。分别核对 feature 与 health 的容量，buffer 不装入举措。根据实际装入两桶的人周重算 `nowLoad`，最大为 1。只有 `nowLoad > 0.9` 时填 `loadWarning: "tight"`，其他情况省略该字段。

装不下的举措降到 Next、缩减后重算，或明确放入 `notDoing`。降级时输出该条目的 `adjustments`，`rule` 用 `C3`，以该条目的稳定 `itemId` 关联。所有输入举措必须恰好出现一次。确定性排程结果中的容量和调整原样保留，无上一版可对比时将 `changeLog` 设为空数组。

始终返回 `internal-detailed` 和 `external-safe` 两个视图。外部视图只列已宣布且符合对外条件的 Now 或 Next 条目。只有输入举措明确设置 `announced: true` 才算已宣布；缺少该字段时留在内部视图。没有对外条目时，`external-safe.itemIds` 为空数组。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S069-roadmap-planning.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S069-roadmap-planning.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：calendar.read
- optional：knowledge.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
