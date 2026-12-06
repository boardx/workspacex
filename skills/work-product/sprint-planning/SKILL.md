---
name: sprint-planning
version: 1.0.2
capability_id: WX-WORK-S070
metadata:
  work:
    stableId: S070
    domain: "Product & Delivery"
    riskClass: low
    dependencies:
      required: []
      optional:
        - knowledge.read
        - team.roster.read
        - sprint.history.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/sprint-planning/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/planning-cadence/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S070
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - plan
            - replan
            - review
        locale:
          enum:
            - zh-CN
            - en-US
        market:
          enum:
            - CN
            - US
            - global
        sprint:
          type: object
          properties:
            name:
              type: string
            startDate:
              type: string
            endDate:
              type: string
            timeZone:
              type: string
          required:
            - name
            - startDate
            - endDate
            - timeZone
          additionalProperties: false
        workCalendarRef:
          type: string
        holidayCalendarRef:
          type: string
        team:
          type: object
          properties:
            teamId:
              type: string
            members:
              type: array
              items:
                type: object
                properties:
                  principalId:
                    type: string
                  allocation:
                    type: number
                    exclusiveMinimum: 0
                    maximum: 1
                  ptoDates:
                    type: array
                    items:
                      type: string
                  onCallDates:
                    type: array
                    items:
                      type: string
                  recurringMeetingHoursPerWeek:
                    type: number
                required:
                  - principalId
                  - allocation
                additionalProperties: false
            hoursPerDay:
              type: number
              minimum: 4
              maximum: 10
            ceremonyHours:
              type: number
            onCallDrag:
              type: number
              minimum: 0
              maximum: 1
          required:
            - teamId
            - members
            - hoursPerDay
            - ceremonyHours
          additionalProperties: false
        estimation:
          type: object
          properties:
            unit:
              enum:
                - points
                - person-days
            scale:
              const: fibonacci
          required:
            - unit
          additionalProperties: false
          if:
            properties:
              unit:
                const: person-days
          then:
            not:
              required:
                - scale
        velocityHistory:
          type: array
          items:
            type: object
            properties:
              sprintId:
                type: string
              completedPoints:
                type: number
              availablePersonDays:
                type: number
            required:
              - sprintId
              - completedPoints
              - availablePersonDays
            additionalProperties: false
          maxItems: 12
        loadCeiling:
          type: number
          minimum: 0.6
          maximum: 0.85
        prdReadinessRef:
          type: object
          properties:
            skill:
              const: S067
            outputId:
              type: string
          required:
            - skill
            - outputId
          additionalProperties: false
        handoffRef:
          type: object
          properties:
            skill:
              const: S076
            outputId:
              type: string
          required:
            - skill
            - outputId
          additionalProperties: false
        prioritizationRef:
          type: object
          properties:
            skill:
              const: S068
            outputId:
              type: string
          required:
            - skill
            - outputId
          additionalProperties: false
        candidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
              title:
                type: string
              origin:
                enum:
                  - s076-draft
                  - carryover
                  - manual
              draftKind:
                enum:
                  - vertical-slice
                  - shared-component
              requirementIds:
                type: array
                items:
                  type: string
              estimate:
                type: object
                properties:
                  value:
                    type: number
                  source:
                    enum:
                      - team
                      - carryover-remaining
                      - skill-proposed
                required:
                  - value
                  - source
                additionalProperties: false
              carryReason:
                enum:
                  - underestimated
                  - blocked-external
                  - blocked-internal
                  - interrupted
                  - scope-grew
                  - deprioritized-midsprint
              carryCount:
                type: number
              dependencies:
                type: array
                items:
                  type: object
                  properties:
                    'on':
                      type: string
                    party:
                      enum:
                        - internal
                        - external
                    status:
                      enum:
                        - resolved
                        - open
                    expectedBy:
                      type: string
                  required:
                    - 'on'
                    - party
                    - status
                  additionalProperties: false
              assigneeHint:
                type: string
            required:
              - candidateId
              - title
              - origin
            additionalProperties: false
            if:
              properties:
                origin:
                  const: carryover
            then:
              required:
                - carryReason
              properties:
                estimate:
                  properties:
                    source:
                      const: carryover-remaining
          minItems: 1
          maxItems: 150
        goalAnchors:
          type: array
          items:
            type: string
        currentPlan:
          type: object
          properties:
            planId:
              type: string
            mode:
              enum:
                - plan
                - replan
            sprint:
              type: object
              properties:
                name:
                  type: string
                startDate:
                  type: string
                endDate:
                  type: string
                timeZone:
                  type: string
              required:
                - name
                - startDate
                - endDate
                - timeZone
              additionalProperties: false
            status:
              enum:
                - ready-for-commit
                - draft-needs-estimates
                - over-scope
                - goal-invalid
            entry:
              type: object
              properties:
                mode:
                  enum:
                    - w030-verified
                    - unverified-backlog
                prdReadiness:
                  const: ready
                handoffReadiness:
                  enum:
                    - ready
                    - ready-with-gaps
                gapsAcceptedBy:
                  type: string
              required:
                - mode
              additionalProperties: false
            capacity:
              type: object
              properties:
                unit:
                  enum:
                    - points
                    - person-days
                basis:
                  enum:
                    - velocity
                    - cold-start
                workingDays:
                  type: number
                calendarRef:
                  type:
                    - string
                    - 'null'
                people:
                  type: array
                  items:
                    type: object
                    properties:
                      principalId:
                        type: string
                      availableDays:
                        type: number
                      deductions:
                        type: array
                        items:
                          type: object
                          properties:
                            kind:
                              enum:
                                - pto
                                - ceremony
                                - meeting
                                - on-call
                                - allocation
                            amount:
                              type: number
                            source:
                              enum:
                                - server-roster
                                - declared-by-caller
                          required:
                            - kind
                            - amount
                            - source
                          additionalProperties: false
                    required:
                      - principalId
                      - availableDays
                      - deductions
                    additionalProperties: false
                totalPersonDays:
                  type: number
                baseVelocity:
                  type: number
                velocitySprintIds:
                  type: array
                  items:
                    type: string
                capacity:
                  type: number
                loadCeiling:
                  type: number
                  minimum: 0.6
                  maximum: 0.85
              required:
                - unit
                - basis
                - workingDays
                - calendarRef
                - people
                - totalPersonDays
                - capacity
                - loadCeiling
              additionalProperties: false
            goal:
              type: object
              properties:
                text:
                  type: string
                requirementIds:
                  type: array
                  items:
                    type: string
                anchors:
                  type: array
                  items:
                    type: string
                status:
                  enum:
                    - ok
                    - depends-on-stretch
                    - is-list
                    - invalidated
              required:
                - text
                - requirementIds
                - anchors
                - status
              additionalProperties: false
            committed:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  estimate:
                    type: number
                  estimateSource:
                    enum:
                      - team
                      - carryover-remaining
                  s068Tier:
                    enum:
                      - must
                      - should
                      - none
                  reason:
                    enum:
                      - must
                      - should
                      - carryover
                      - shared-prerequisite
                required:
                  - candidateId
                  - estimate
                  - estimateSource
                  - s068Tier
                  - reason
                additionalProperties: false
            stretch:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  estimate:
                    type:
                      - number
                      - 'null'
                  estimateSource:
                    enum:
                      - team
                      - carryover-remaining
                      - skill-proposed
                  whyStretch:
                    enum:
                      - capacity
                      - external-dependency
                      - skill-estimate-only
                      - must-not-fit
                required:
                  - candidateId
                  - estimate
                  - estimateSource
                  - whyStretch
                additionalProperties: false
            excluded:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  why:
                    enum:
                      - over-capacity
                      - deprioritized
                      - too-large
                      - dependency-cycle
                required:
                  - candidateId
                  - why
                additionalProperties: false
            mustNotFit:
              type: array
              items:
                type: string
            needsEstimate:
              type: array
              items:
                type: string
            tooLarge:
              type: array
              items:
                type: string
            load:
              type: object
              properties:
                committed:
                  type: number
                stretch:
                  type: number
                committedRatio:
                  type: number
                  maximum: 0.85
              required:
                - committed
                - stretch
                - committedRatio
              additionalProperties: false
            risks:
              type: array
              items:
                type: object
                properties:
                  kind:
                    enum:
                      - no-velocity-baseline
                      - external-dependency
                      - chronic-carryover
                      - individual-overload
                      - bus-factor
                      - end-of-sprint-absence
                  refs:
                    type: array
                    items:
                      type: string
                  detail:
                    type: string
                required:
                  - kind
                  - refs
                  - detail
                additionalProperties: false
            assumptions:
              type: array
              items:
                type: string
            handoff:
              type: object
              properties:
                S142:
                  type: object
                  properties:
                    mode:
                      const: sprint-commit
                    candidates:
                      type: array
                      items:
                        type: object
                        properties:
                          candidateId:
                            type: string
                          title:
                            type: string
                          ownerHint:
                            type: 'null'
                          executorHint:
                            type:
                              - string
                              - 'null'
                          dueAsStated:
                            type:
                              - string
                              - 'null'
                          riskLevel:
                            anyOf:
                              - const: R1
                              - const: R2
                              - const: R3
                              - type: 'null'
                          waitingOn:
                            type:
                              - string
                              - 'null'
                          predecessorCandidateIds:
                            type: array
                            items:
                              type: string
                          sourceRefs:
                            type: array
                            items:
                              type: object
                              properties:
                                kind:
                                  enum:
                                    - s017-task
                                    - s154-step
                                    - s141-request
                                    - s068-backlog
                                    - chat-turn
                                id:
                                  type: string
                              required:
                                - kind
                                - id
                              additionalProperties: false
                            minItems: 1
                        required:
                          - candidateId
                          - title
                          - ownerHint
                          - sourceRefs
                        additionalProperties: false
                  required:
                    - mode
                    - candidates
                  additionalProperties: false
              additionalProperties: false
          required:
            - planId
            - mode
            - sprint
            - status
            - entry
            - capacity
            - goal
            - committed
            - stretch
            - excluded
            - mustNotFit
            - needsEstimate
            - tooLarge
            - load
            - risks
            - assumptions
            - handoff
          additionalProperties: false
          if:
            properties:
              status:
                const: ready-for-commit
          then:
            properties:
              goal:
                properties:
                  status:
                    const: ok
              needsEstimate:
                maxItems: 0
              mustNotFit:
                maxItems: 0
        asOf:
          type: string
      required:
        - mode
        - locale
        - market
        - sprint
        - team
        - estimation
        - candidates
      additionalProperties: false
      allOf:
        - if:
            properties:
              market:
                const: CN
          then:
            required:
              - workCalendarRef
        - if:
            properties:
              mode:
                enum:
                  - replan
                  - review
          then:
            required:
              - currentPlan
        - if:
            properties:
              mode:
                const: replan
          then:
            required:
              - asOf
    outputSchema:
      anyOf:
        - type: object
          properties:
            planId:
              type: string
            mode:
              enum:
                - plan
                - replan
            sprint:
              type: object
              properties:
                name:
                  type: string
                startDate:
                  type: string
                endDate:
                  type: string
                timeZone:
                  type: string
              required:
                - name
                - startDate
                - endDate
                - timeZone
              additionalProperties: false
            status:
              enum:
                - ready-for-commit
                - draft-needs-estimates
                - over-scope
                - goal-invalid
            entry:
              type: object
              properties:
                mode:
                  enum:
                    - w030-verified
                    - unverified-backlog
                prdReadiness:
                  const: ready
                handoffReadiness:
                  enum:
                    - ready
                    - ready-with-gaps
                gapsAcceptedBy:
                  type: string
              required:
                - mode
              additionalProperties: false
            capacity:
              type: object
              properties:
                unit:
                  enum:
                    - points
                    - person-days
                basis:
                  enum:
                    - velocity
                    - cold-start
                workingDays:
                  type: number
                calendarRef:
                  type:
                    - string
                    - 'null'
                people:
                  type: array
                  items:
                    type: object
                    properties:
                      principalId:
                        type: string
                      availableDays:
                        type: number
                      deductions:
                        type: array
                        items:
                          type: object
                          properties:
                            kind:
                              enum:
                                - pto
                                - ceremony
                                - meeting
                                - on-call
                                - allocation
                            amount:
                              type: number
                            source:
                              enum:
                                - server-roster
                                - declared-by-caller
                          required:
                            - kind
                            - amount
                            - source
                          additionalProperties: false
                    required:
                      - principalId
                      - availableDays
                      - deductions
                    additionalProperties: false
                totalPersonDays:
                  type: number
                baseVelocity:
                  type: number
                velocitySprintIds:
                  type: array
                  items:
                    type: string
                capacity:
                  type: number
                loadCeiling:
                  type: number
                  minimum: 0.6
                  maximum: 0.85
              required:
                - unit
                - basis
                - workingDays
                - calendarRef
                - people
                - totalPersonDays
                - capacity
                - loadCeiling
              additionalProperties: false
            goal:
              type: object
              properties:
                text:
                  type: string
                requirementIds:
                  type: array
                  items:
                    type: string
                anchors:
                  type: array
                  items:
                    type: string
                status:
                  enum:
                    - ok
                    - depends-on-stretch
                    - is-list
                    - invalidated
              required:
                - text
                - requirementIds
                - anchors
                - status
              additionalProperties: false
            committed:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  estimate:
                    type: number
                  estimateSource:
                    enum:
                      - team
                      - carryover-remaining
                  s068Tier:
                    enum:
                      - must
                      - should
                      - none
                  reason:
                    enum:
                      - must
                      - should
                      - carryover
                      - shared-prerequisite
                required:
                  - candidateId
                  - estimate
                  - estimateSource
                  - s068Tier
                  - reason
                additionalProperties: false
            stretch:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  estimate:
                    type:
                      - number
                      - 'null'
                  estimateSource:
                    enum:
                      - team
                      - carryover-remaining
                      - skill-proposed
                  whyStretch:
                    enum:
                      - capacity
                      - external-dependency
                      - skill-estimate-only
                      - must-not-fit
                required:
                  - candidateId
                  - estimate
                  - estimateSource
                  - whyStretch
                additionalProperties: false
            excluded:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  why:
                    enum:
                      - over-capacity
                      - deprioritized
                      - too-large
                      - dependency-cycle
                required:
                  - candidateId
                  - why
                additionalProperties: false
            mustNotFit:
              type: array
              items:
                type: string
            needsEstimate:
              type: array
              items:
                type: string
            tooLarge:
              type: array
              items:
                type: string
            load:
              type: object
              properties:
                committed:
                  type: number
                stretch:
                  type: number
                committedRatio:
                  type: number
                  maximum: 0.85
              required:
                - committed
                - stretch
                - committedRatio
              additionalProperties: false
            risks:
              type: array
              items:
                type: object
                properties:
                  kind:
                    enum:
                      - no-velocity-baseline
                      - external-dependency
                      - chronic-carryover
                      - individual-overload
                      - bus-factor
                      - end-of-sprint-absence
                  refs:
                    type: array
                    items:
                      type: string
                  detail:
                    type: string
                required:
                  - kind
                  - refs
                  - detail
                additionalProperties: false
            assumptions:
              type: array
              items:
                type: string
            handoff:
              type: object
              properties:
                S142:
                  type: object
                  properties:
                    mode:
                      const: sprint-commit
                    candidates:
                      type: array
                      items:
                        type: object
                        properties:
                          candidateId:
                            type: string
                          title:
                            type: string
                          ownerHint:
                            type: 'null'
                          executorHint:
                            type:
                              - string
                              - 'null'
                          dueAsStated:
                            type:
                              - string
                              - 'null'
                          riskLevel:
                            anyOf:
                              - const: R1
                              - const: R2
                              - const: R3
                              - type: 'null'
                          waitingOn:
                            type:
                              - string
                              - 'null'
                          predecessorCandidateIds:
                            type: array
                            items:
                              type: string
                          sourceRefs:
                            type: array
                            items:
                              type: object
                              properties:
                                kind:
                                  enum:
                                    - s017-task
                                    - s154-step
                                    - s141-request
                                    - s068-backlog
                                    - chat-turn
                                id:
                                  type: string
                              required:
                                - kind
                                - id
                              additionalProperties: false
                            minItems: 1
                        required:
                          - candidateId
                          - title
                          - ownerHint
                          - sourceRefs
                        additionalProperties: false
                  required:
                    - mode
                    - candidates
                  additionalProperties: false
              additionalProperties: false
          required:
            - planId
            - mode
            - sprint
            - status
            - entry
            - capacity
            - goal
            - committed
            - stretch
            - excluded
            - mustNotFit
            - needsEstimate
            - tooLarge
            - load
            - risks
            - assumptions
            - handoff
          additionalProperties: false
          if:
            properties:
              status:
                const: ready-for-commit
          then:
            properties:
              goal:
                properties:
                  status:
                    const: ok
              needsEstimate:
                maxItems: 0
              mustNotFit:
                maxItems: 0
        - type: object
          properties:
            planRef:
              type: string
            findings:
              type: array
              items:
                type: object
                properties:
                  code:
                    enum:
                      - OVER_CEILING
                      - GOAL_MISSING
                      - GOAL_IS_LIST
                      - GOAL_DEPENDS_ON_STRETCH
                      - SKILL_ESTIMATE_COMMITTED
                      - CARRYOVER_NO_REASON
                      - CHRONIC_CARRYOVER
                      - NO_BUFFER_COLD_START
                      - SHARED_COMPONENT_ORDER
                  refs:
                    type: array
                    items:
                      type: string
                  detail:
                    type: string
                required:
                  - code
                  - refs
                  - detail
                additionalProperties: false
          required:
            - planRef
            - findings
          additionalProperties: false
---

# 冲刺规划（S070）

> Work Skill · v2 实体编号 S070 · 领域 Product & Delivery
> 依据 `requirements/work-stack-v2/skills/S070-sprint-planning.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

按团队实际容量划分承诺项和 stretch 项，给出 Sprint Backlog 预测。沿用 S068 的优先级和 S142 的负责人。

## 先算容量，再分配承诺项

1. 按冲刺起止日期（含首尾）计算工作日。优先用可读的团队工作日历；非中国市场未提供节假日日历时仅计周一至周五，中国市场无法解析工作日历时返回 `CALENDAR_UNRESOLVED`。
2. 用授权团队名册的成员和投入比例计算容量。逐人扣除工作日内的休假、仪式、例会和值班折损，再乘该成员的投入比例并求和。
3. 速度历史不足三个冲刺时，使用 `capacity.basis = "cold-start"`、`capacity.unit = "person-days"`、`capacity.loadCeiling = 0.6`。`capacity.capacity` 是未乘 60% 的总可用人日；同时在 `risks` 加入 `no-velocity-baseline`。以点数估算且有足够历史时，用最近三个冲刺的速度中位数按可用人日比例调整，承诺上限默认 80%，最高 85%。
4. 直接规划时，有团队估算、依赖已满足、与目标一致且在上限内的候选可进入承诺。单项恰好 5 人日仍可进入承诺，超过才进入 `tooLarge`。`load.committed` 为承诺项估算之和，`load.committedRatio = load.committed / capacity.capacity`。承诺与 stretch 的总量最多占可用容量的 100%。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S070-sprint-planning.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S070-sprint-planning.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read, team.roster.read, sprint.history.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
