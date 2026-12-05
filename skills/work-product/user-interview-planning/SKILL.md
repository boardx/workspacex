---
name: user-interview-planning
version: 1.2.2
capability_id: WX-WORK-S062
metadata:
  work:
    stableId: S062
    domain: "Product"
    riskClass: low
    dependencies:
      required: []
      optional:
        - knowledge.read
        - interview.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "design/skills/user-research/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/customer-interviews/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S062
    inputSchema:
      anyOf:
        - type: object
          properties:
            mode:
              enum:
                - discovery
                - evaluative
                - learning-needs
            decision:
              type: string
            context:
              type: object
              properties:
                who:
                  type: string
                situation:
                  type: string
              required:
                - who
                - situation
              additionalProperties: false
            hypotheses:
              type: array
              items:
                type: object
                properties:
                  hypothesisId:
                    type: string
                  text:
                    type: string
                required:
                  - hypothesisId
                  - text
                additionalProperties: false
            priorEvidence:
              type: array
              items:
                type: object
                properties:
                  evidenceRef:
                    type: string
                  summary:
                    type: string
                required:
                  - evidenceRef
                  - summary
                additionalProperties: false
            concept:
              type: object
              properties:
                conceptRef:
                  type: string
                description:
                  type: string
              required:
                - conceptRef
                - description
              additionalProperties: false
            targetPopulation:
              type: string
            constraints:
              type: object
              properties:
                plannedMinutes:
                  type: integer
                  minimum: 15
                  maximum: 120
                maxSessions:
                  type: integer
                  minimum: 1
                  maximum: 60
                channels:
                  type: array
                  items:
                    enum:
                      - existing-customers
                      - csm-referral
                      - in-product-intercept
                      - panel-vendor
                      - own-students
                      - school-partner
                      - internal-staff
                      - public-post
                modality:
                  type: array
                  items:
                    enum:
                      - remote-video
                      - remote-audio
                      - in-person
                incentive:
                  type: object
                  properties:
                    kind:
                      enum:
                        - cash
                        - gift-card
                        - service-credit
                        - course-credit
                        - none
                    note:
                      type: string
                  required:
                    - kind
                  additionalProperties: false
                languages:
                  type: array
                  items:
                    enum:
                      - zh-CN
                      - en-US
                jurisdiction:
                  enum:
                    - CN
                    - US
                    - CN+US
              required:
                - plannedMinutes
                - maxSessions
                - channels
                - modality
                - languages
                - jurisdiction
              additionalProperties: false
            domainProfile:
              enum:
                - product
                - learning
            existingInterviewId:
              type: string
            locale:
              enum:
                - zh-CN
                - en-US
          required:
            - mode
            - context
            - targetPopulation
            - constraints
            - locale
          additionalProperties: false
        - type: object
          description: Rejection-only envelope. Prohibited roster fields are never used as plan data.
          anyOf:
            - &hasRosterField
              type: object
              anyOf:
                - required: [participants]
                - required: [contacts]
                - required: [phone]
                - required: [email]
                - required: [wechat]
            - required: [context]
              properties:
                context: *hasRosterField
            - required: [concept]
              properties:
                concept: *hasRosterField
            - required: [hypotheses]
              properties:
                hypotheses:
                  type: array
                  contains: *hasRosterField
            - required: [priorEvidence]
              properties:
                priorEvidence:
                  type: array
                  contains: *hasRosterField
            - required: [constraints]
              properties:
                constraints:
                  anyOf:
                    - *hasRosterField
                    - type: object
                      required: [incentive]
                      properties:
                        incentive: *hasRosterField
    outputSchema:
      anyOf:
        - type: object
          properties:
            planId:
              type: string
            mode:
              enum:
                - discovery
                - evaluative
                - learning-needs
            domainProfile:
              enum:
                - product
                - learning
            locale:
              enum:
                - zh-CN
                - en-US
            status:
              enum:
                - ready-for-review
                - blocked
                - needs-clarification
            evidenceMode:
              const: participant
            decision:
              type: string
            clarificationsNeeded:
              type: array
              items:
                type: object
                properties:
                  field:
                    enum:
                      - decision
                      - targetPopulation
                      - concept
                      - constraints
                  why:
                    type: string
                required:
                  - field
                  - why
                additionalProperties: false
            researchQuestions:
              type: array
              items:
                type: object
                properties:
                  questionId:
                    type: string
                  text:
                    type: string
                  priorEvidence:
                    anyOf:
                      - type: array
                        items:
                          type: string
                      - const: none
                  gap:
                    type: string
                  falsifiableBy:
                    type: string
                required:
                  - questionId
                  - text
                  - priorEvidence
                  - gap
                  - falsifiableBy
                additionalProperties: false
              maxItems: 5
            droppedRqs:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  reason:
                    enum:
                      - already-answered
                      - out-of-scope
                required:
                  - text
                  - reason
                additionalProperties: false
            notAnswerableByInterview:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  suggestedMethod:
                    enum:
                      - survey
                      - usage-analytics
                      - a-b-test
                      - usability-test
                required:
                  - text
                  - suggestedMethod
                additionalProperties: false
            strata:
              type: array
              items:
                type: object
                properties:
                  stratumId:
                    type: string
                  label:
                    type: string
                  criterion:
                    type: string
                  rqIds:
                    type: array
                    items:
                      type: string
                  isNonCompleterStratum:
                    type: boolean
                  plannedPerStratum:
                    type: integer
                    minimum: 3
                  generalizationEligible:
                    type: boolean
                required:
                  - stratumId
                  - label
                  - criterion
                  - rqIds
                  - isNonCompleterStratum
                  - plannedPerStratum
                  - generalizationEligible
                additionalProperties: false
            screener:
              type: array
              items:
                type: object
                properties:
                  screenerId:
                    type: string
                  text:
                    type: string
                  qualifyIf:
                    type: string
                  disqualifyIf:
                    type:
                      - string
                      - 'null'
                  rqIds:
                    type: array
                    items:
                      type: string
                required:
                  - screenerId
                  - text
                  - qualifyIf
                  - disqualifyIf
                  - rqIds
                additionalProperties: false
            recruitmentBias:
              type: array
              items:
                type: object
                properties:
                  channel:
                    type: string
                  risk:
                    type: string
                  mitigation:
                    type: string
                required:
                  - channel
                  - risk
                  - mitigation
                additionalProperties: false
            sampleRationale:
              type: string
            stoppingRule:
              type: object
              properties:
                noNewCodeConsecutiveSessions:
                  const: 2
                maxSessions:
                  type: number
              required:
                - noNewCodeConsecutiveSessions
                - maxSessions
              additionalProperties: false
            consentPlan:
              type: array
              items:
                type: object
                properties:
                  item:
                    enum:
                      - record
                      - transcript
                      - ai_analysis
                      - attribution
                  whyNeeded:
                    type: string
                  ifDeclined:
                    type: string
                required:
                  - item
                  - whyNeeded
                  - ifDeclined
                additionalProperties: false
              minItems: 4
              maxItems: 4
              allOf:
                - contains:
                    properties:
                      item:
                        const: record
                - contains:
                    properties:
                      item:
                        const: transcript
                - contains:
                    properties:
                      item:
                        const: ai_analysis
                - contains:
                    properties:
                      item:
                        const: attribution
            sensitiveQuestions:
              type: array
              items:
                type: object
                properties:
                  questionRef:
                    type: string
                  necessity:
                    type: string
                  necessityRqIds:
                    type: array
                    items:
                      type: string
                  skippable:
                    const: true
                  alternativeWording:
                    type: string
                required:
                  - questionRef
                  - necessity
                  - necessityRqIds
                  - skippable
                  - alternativeWording
                additionalProperties: false
            removedSensitiveQuestions:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  reason:
                    type: string
                required:
                  - text
                  - reason
                additionalProperties: false
            guide: &interviewGuideSchema
              type: array
              items:
                type: object
                properties:
                  sectionId:
                    type: string
                  section:
                    enum:
                      - warmup
                      - core
                      - counterexample
                      - closing
                  objective:
                    type: string
                  minutes:
                    type: number
                  order:
                    type: number
                  items:
                    type: array
                    items:
                      type: object
                      properties:
                        itemId:
                          type: string
                        kind:
                          enum:
                            - question
                            - probe
                            - script
                        text:
                          type: string
                        rqIds:
                          type: array
                          items:
                            type: string
                        parentItemId:
                          type: string
                      required:
                        - itemId
                        - kind
                        - text
                        - rqIds
                      additionalProperties: false
                      allOf:
                        - if:
                            properties:
                              kind:
                                not:
                                  const: script
                          then:
                            properties:
                              rqIds:
                                minItems: 1
                        - if:
                            properties:
                              kind:
                                const: probe
                          then:
                            required:
                              - parentItemId
                required:
                  - sectionId
                  - section
                  - objective
                  - minutes
                  - order
                  - items
                additionalProperties: false
            localizedGuides:
              type: array
              items:
                type: object
                properties:
                  locale:
                    enum: [zh-CN, en-US]
                  guide: *interviewGuideSchema
                required: [locale, guide]
                additionalProperties: false
            qualityFindings:
              type: array
              items:
                type: object
                properties:
                  code:
                    enum:
                      - LEADING_WORDING
                      - DOUBLE_BARRELLED
                      - YES_NO_ONLY
                      - MISSING_EXPERIENCE_ANCHOR
                      - MISSING_COUNTEREXAMPLE
                      - DUPLICATE_INTENT
                      - GOAL_NOT_COVERED
                      - HYPOTHETICAL_PURCHASE
                      - SOLUTION_PITCH
                      - HYPOTHESIS_LEAK
                      - SURVIVOR_ONLY_SAMPLE
                      - SENSITIVE_WITHOUT_NECESSITY
                      - CONSENT_AS_EXCLUSION
                      - UNMAPPED_ITEM
                      - OVER_TIME
                  severity:
                    enum:
                      - warning
                      - blocking
                  itemId:
                    type:
                      - string
                      - 'null'
                  rqIds:
                    type: array
                    items:
                      type: string
                  message:
                    type: string
                required:
                  - code
                  - severity
                  - itemId
                  - rqIds
                  - message
                additionalProperties: false
            schedule:
              type: array
              items:
                type: object
                properties:
                  step:
                    enum:
                      - pilot
                      - recruit
                      - sessions
                      - synthesis-handoff
                  relativeWeek:
                    type: number
                  owner:
                    type: 'null'
                required:
                  - step
                  - relativeWeek
                  - owner
                additionalProperties: false
            pilotExcludedFromCorpus:
              const: true
            limitations:
              type: array
              items:
                type: string
          required:
            - planId
            - mode
            - domainProfile
            - locale
            - status
            - evidenceMode
            - decision
            - clarificationsNeeded
            - researchQuestions
            - droppedRqs
            - notAnswerableByInterview
            - strata
            - screener
            - recruitmentBias
            - sampleRationale
            - stoppingRule
            - consentPlan
            - sensitiveQuestions
            - removedSensitiveQuestions
            - guide
            - qualityFindings
            - schedule
            - pilotExcludedFromCorpus
            - limitations
          additionalProperties: false
          allOf:
            - if:
                properties:
                  status:
                    const: needs-clarification
              then:
                properties:
                  clarificationsNeeded:
                    minItems: 1
                  guide:
                    maxItems: 0
                  screener:
                    maxItems: 0
              else:
                properties:
                  clarificationsNeeded:
                    maxItems: 0
                  researchQuestions:
                    minItems: 1
            - if:
                properties:
                  status:
                    const: blocked
              then:
                properties:
                  qualityFindings:
                    contains:
                      properties:
                        severity:
                          const: blocking
              else:
                properties:
                  qualityFindings:
                    not:
                      contains:
                        properties:
                          severity:
                            const: blocking
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [S062_INVALID_INPUT, S062_PII_IN_REQUEST, S062_NOT_INVOCABLE, S062_INTERVIEW_NOT_VISIBLE, S062_CAPABILITY_NOT_GRANTED, S062_THRESHOLD_UNAVAILABLE]
                retryable:
                  type: boolean
                detail:
                  type: object
                  properties:
                    rule: {type: string}
                    keys: {type: array, items: {type: string}}
                    path: {enum: [chat, workflow]}
                    category: {type: string}
                    interviewId: {type: string}
                  additionalProperties: false
              required: [code, retryable]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 用户访谈规划（S062）

> Work Skill · v2 实体编号 S062 · 领域 Product
> 依据 `requirements/work-stack-v2/skills/S062-user-interview-planning.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

从决策问题推出研究问题、证据缺口与方法映射，产出带分层下限与停止规则的招募计划与提纲。

## 交接与追问核对

如果 `context.situation` 显式给出标记为 RQ 的研究问题，先排除已被证据回答、超范围、需用其他方法以及不必要的敏感问题。其余保留原序和原文，按顺序编号 `RQ1`、`RQ2` 等。下游按这些编号和文字对账，不改写成主持人的访谈提问。

提纲按 `warmup`、`core`、`counterexample`、`closing` 排列，每段至少有两条独立的 `question`。每条研究问题至少在核心段和反例段各有一个问题。核心问题使用 `core-<RQ编号>`；紧跟该问题的追问使用 `core-<RQ编号>-probe`，`parentItemId` 写前一条核心问题的完整 ID。追问继承父问题所覆盖的研究问题。纯致谢和权利告知标为 `script`。

先核对具体决策、招募分层、试访是否留出名额、各段时长及题目质量。缺具体决策或目标人群时输出 `needs-clarification`。存在阻塞项时输出 `blocked`。计划完整且无阻塞项时输出 `ready-for-review`，由人工审阅后再执行。试访资料不进入正式访谈证据集，同意、跳题和退出权不作为招募筛除条件。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S062-user-interview-planning.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S062-user-interview-planning.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read, interview.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
