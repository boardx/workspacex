---
name: lead-triage
version: 1.0.5
capability_id: WX-WORK-S025
metadata:
  work:
    stableId: S025
    domain: "Sales"
    riskClass: low
    dependencies:
      required: []
      optional:
        - "crm.read"
        - "email.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/lead-triage/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/route-lead/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S025
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - single
            - backlog
            - workflow-gate
        asOf:
          type: string
          format: date-time
        jurisdiction:
          enum:
            - CN
            - US
            - mixed
        callerClaims:
          type: object
          properties:
            actingUserId:
              type: string
            scope:
              type: object
              properties:
                kind:
                  enum:
                    - self
                    - team-queue
                    - lead-refs
                queueId:
                  type: string
                leadRefs:
                  type: array
                  items:
                    type: string
              required:
                - kind
              additionalProperties: false
          required:
            - actingUserId
            - scope
          additionalProperties: false
        leads:
          type: array
          items:
            type: object
            properties:
              leadRef:
                type: string
              source:
                type: string
              channel:
                enum:
                  - web-form
                  - event
                  - referral
                  - inbound-email
                  - inbound-call
                  - list-import
                  - partner
                  - other
              fields:
                type: object
                additionalProperties:
                  type:
                    - string
                    - number
                    - 'null'
              message:
                type: string
              ownerId:
                type: string
            required:
              - leadRef
              - source
              - fields
            additionalProperties: false
        accountTiering:
          type: object
          properties:
            resultRef:
              type: string
            byLead:
              type: object
              additionalProperties:
                type: object
                properties:
                  sourceAccountRef:
                    type: string
                  tier:
                    enum:
                      - A
                      - B
                      - C
                      - deprioritize
                      - unscorable
                      - fit-only
                  accountMatch:
                    enum:
                      - unique
                      - ambiguous
                      - none
                  hardDqIds:
                    type: array
                    items:
                      type: string
                  ownerId:
                    type: string
                required:
                  - tier
                  - accountMatch
                  - hardDqIds
                additionalProperties: false
          required:
            - resultRef
            - byLead
          additionalProperties: false
        customerIntelRefs:
          type: object
          additionalProperties:
            type: string
        triageConfig:
          type: object
          properties:
            framework:
              enum:
                - bant
                - meddicc-lite
                - custom
            customDimensions:
              type: array
              items:
                type: string
            hardDqRules:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  description:
                    type: string
                  field:
                    type: string
                  op:
                    enum:
                      - eq
                      - in
                      - matches
                  value:
                    anyOf:
                      - type: string
                      - type: array
                        items:
                          type: string
                required:
                  - id
                  - description
                  - field
                  - op
                  - value
                additionalProperties: false
            softDqRules:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  description:
                    type: string
                  field:
                    type: string
                  op:
                    enum:
                      - lt
                      - gt
                      - eq
                      - in
                  value:
                    anyOf:
                      - type: string
                      - type: number
                      - type: array
                        items:
                          type: string
                required:
                  - id
                  - description
                  - field
                  - op
                  - value
                additionalProperties: false
            sourceWeights:
              type: object
              additionalProperties:
                enum:
                  - high
                  - med
                  - low
            priorityQuota:
              type: object
              properties:
                p0MaxShare:
                  type: number
                  exclusiveMinimum: 0
                  maximum: 1
              additionalProperties: false
            priorityMatrix:
              type: object
              properties:
                base:
                  type: object
                  additionalProperties:
                    type: object
                    properties:
                      high:
                        enum:
                          - P0
                          - P1
                          - P2
                      med:
                        enum:
                          - P0
                          - P1
                          - P2
                      low:
                        enum:
                          - P0
                          - P1
                          - P2
                    required:
                      - high
                      - med
                      - low
                    additionalProperties: false
                weak:
                  type: object
                  properties:
                    CN:
                      enum:
                        - cap-P1
                        - down-one
                        - none
                    US:
                      enum:
                        - cap-P1
                        - down-one
                        - none
                  required:
                    - CN
                    - US
                  additionalProperties: false
              additionalProperties: false
            slaHours:
              type: object
              properties:
                P0:
                  type: number
                  exclusiveMinimum: 0
                P1:
                  type: number
                  exclusiveMinimum: 0
                P2:
                  type: number
                  exclusiveMinimum: 0
              additionalProperties: false
            routingRules:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  when:
                    type: object
                    additionalProperties:
                      anyOf:
                        - type: string
                        - type: array
                          items:
                            type: string
                  routeTo:
                    type: string
                required:
                  - id
                  - when
                  - routeTo
                additionalProperties: false
            freeEmailDomains:
              type: array
              items:
                type: string
            handoffChannelRef:
              type: string
          additionalProperties: false
        submissionMeta:
          type: object
          additionalProperties:
            type: object
            properties:
              ipHash:
                type: string
              deviceHash:
                type: string
              submittedAt:
                type: string
            required:
              - submittedAt
            additionalProperties: false
      required:
        - mode
        - asOf
        - jurisdiction
        - callerClaims
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - single
            - backlog
            - workflow-gate
        asOf:
          type: string
        asOfSource:
          enum:
            - input
            - upload-max-submitted-at
        scopeVerified:
          type: object
          properties:
            kind:
              enum:
                - self
                - team-queue
                - lead-refs
                - caller-supplied
            narrowedFrom:
              type: string
          required:
            - kind
          additionalProperties: false
        configUsed:
          type: object
          properties:
            framework:
              enum:
                - bant
                - meddicc-lite
                - custom
            defaultsApplied:
              type: array
              items:
                type: string
            configVersion:
              type: string
          required:
            - framework
            - defaultsApplied
          additionalProperties: false
        leads:
          type: array
          items:
            type: object
            properties:
              leadRef:
                type: string
              identityConfidence:
                enum:
                  - verified
                  - plausible
                  - weak
                  - suspect
              identityBasis:
                type: array
                items:
                  type: string
              intent:
                type: object
                properties:
                  level:
                    enum:
                      - high
                      - med
                      - low
                  rows:
                    type: array
                    items:
                      type: object
                      properties:
                        signal:
                          enum:
                            - sourceQuality
                            - messageSpecificity
                            - priorEngagement
                            - timingTrigger
                        state:
                          enum:
                            - value
                            - blank
                            - not-queried
                        observed:
                          type:
                            - string
                            - 'null'
                        strength:
                          enum:
                            - high
                            - med
                            - low
                            - none
                        evidenceRefs:
                          type: array
                          items:
                            type: string
                      required:
                        - signal
                        - state
                        - observed
                        - strength
                        - evidenceRefs
                      additionalProperties: false
                required:
                  - level
                  - rows
                additionalProperties: false
              fitInput:
                type: object
                properties:
                  tier:
                    enum:
                      - A
                      - B
                      - C
                      - deprioritize
                      - unscorable
                      - fit-only
                      - absent
                  accountMatch:
                    enum:
                      - unique
                      - ambiguous
                      - none
                  tieringResultRef:
                    type: string
                required:
                  - tier
                additionalProperties: false
              qualification:
                type: array
                items:
                  type: object
                  properties:
                    dimension:
                      type: string
                    status:
                      enum:
                        - confirmed
                        - indicated
                        - unknown
                        - contradicted
                    evidenceRefs:
                      type: array
                      items:
                        type: string
                    excerpt:
                      type: string
                  required:
                    - dimension
                    - status
                    - evidenceRefs
                  additionalProperties: false
                  if:
                    properties:
                      status:
                        const: confirmed
                  then:
                    properties:
                      evidenceRefs:
                        minItems: 1
              dq:
                type: object
                properties:
                  kind:
                    enum:
                      - hard
                      - account-hard
                  ruleId:
                    type: string
                  evidenceRefs:
                    type: array
                    items:
                      type: string
                required:
                  - kind
                  - ruleId
                  - evidenceRefs
                additionalProperties: false
              softDqIds:
                type: array
                items:
                  type: string
              priority:
                enum:
                  - P0
                  - P1
                  - P2
                  - DQ
                  - hold
              demotedByQuota:
                type: boolean
              holdReason:
                enum:
                  - identity-suspect
                  - account-ambiguous
              routing:
                type: object
                properties:
                  kind:
                    enum:
                      - self
                      - route-to
                      - coordinate-with-owner
                      - unassigned
                      - dq-queue
                  target:
                    type: string
                  ruleId:
                    type: string
                  existingOwnerId:
                    type: string
                required:
                  - kind
                additionalProperties: false
              recommendedStatus:
                enum:
                  - new
                  - working
                  - sales-accepted
                  - nurture
                  - disqualified
                  - hold
              slaDueAt:
                type: string
              firstTouch:
                type: object
                properties:
                  action:
                    enum:
                      - qualification-questions
                      - book-discovery
                      - nurture-sequence
                      - coordinate-internally
                      - polite-decline
                  askDimensions:
                    type: array
                    items:
                      type: string
                  hookRefs:
                    type: array
                    items:
                      type: string
                required:
                  - action
                additionalProperties: false
              rationale:
                type: string
              handoffs:
                type: array
                items:
                  enum:
                    - S034
                    - S021
                    - S022
            required:
              - leadRef
              - identityConfidence
              - identityBasis
              - intent
              - fitInput
              - qualification
              - softDqIds
              - priority
              - demotedByQuota
              - routing
              - recommendedStatus
              - rationale
              - handoffs
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    priority:
                      const: DQ
                then:
                  required:
                    - dq
                  not:
                    required:
                      - slaDueAt
                  properties:
                    routing:
                      properties:
                        kind:
                          const: dq-queue
                    recommendedStatus:
                      const: disqualified
                else:
                  not:
                    required:
                      - dq
                  properties:
                    routing:
                      properties:
                        kind:
                          not:
                            const: dq-queue
                    recommendedStatus:
                      not:
                        const: disqualified
              - if:
                  properties:
                    priority:
                      const: hold
                then:
                  required:
                    - holdReason
                  not:
                    required:
                      - slaDueAt
                  properties:
                    routing:
                      properties:
                        kind:
                          not:
                            const: route-to
                    recommendedStatus:
                      const: hold
                else:
                  not:
                    required:
                      - holdReason
                  properties:
                    recommendedStatus:
                      not:
                        const: hold
              - if:
                  properties:
                    routing:
                      properties:
                        kind:
                          const: coordinate-with-owner
                then:
                  properties:
                    routing:
                      required:
                        - existingOwnerId
                    recommendedStatus:
                      not:
                        const: sales-accepted
              - if:
                  properties:
                    recommendedStatus:
                      const: sales-accepted
                then:
                  properties:
                    priority:
                      enum:
                        - P0
                        - P1
                    identityConfidence:
                      enum:
                        - verified
                        - plausible
              - if:
                  properties:
                    identityConfidence:
                      const: weak
                then:
                  properties:
                    priority:
                      not:
                        const: P0
              - if:
                  properties:
                    identityConfidence:
                      const: suspect
                then:
                  properties:
                    priority:
                      const: hold
              - if:
                  properties:
                    demotedByQuota:
                      const: true
                then:
                  properties:
                    priority:
                      const: P1
        ranking:
          type: array
          items:
            type: string
        summary:
          type: object
          properties:
            P0:
              type: number
            P1:
              type: number
            P2:
              type: number
            DQ:
              type: number
            hold:
              type: number
            coordinateWithOwner:
              type: number
            unassigned:
              type: number
          required:
            - P0
            - P1
            - P2
            - DQ
            - hold
            - coordinateWithOwner
            - unassigned
          additionalProperties: false
        proposedCrmUpdates:
          type: array
          items:
            type: object
            properties:
              leadRef:
                type: string
              field:
                enum:
                  - status
                  - owner
                  - triageSummary
              to:
                type: string
            required:
              - leadRef
              - field
              - to
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              leadRef:
                type: string
              field:
                type: string
              excerpt:
                type: string
            required:
              - leadRef
              - field
              - excerpt
            additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - TRIAGE_INPUT_INVALID
                - TRIAGE_UPSTREAM_MISSING
                - TRIAGE_SCOPE_FORBIDDEN
                - TRIAGE_EMPTY_SCOPE
                - TRIAGE_SOURCE_UNAVAILABLE
                - TRIAGE_CONFIG_CONFLICT
            detail:
              type: string
            ruleIds:
              type: array
              items:
                type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - mode
            - asOf
            - asOfSource
            - scopeVerified
            - configUsed
            - leads
            - summary
            - proposedCrmUpdates
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
---

# 线索分诊（S025）

> Work Skill · v2 实体编号 S025 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S025-lead-triage.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

按 fit/intent 两张表与 BANT / MEDDICC-lite 资格框架子集对线索分级（P0/P1/P2/DQ），只建议到 sales-accepted，SQL 由人确认；已有负责人的客户即路由答案。

## 线索分诊输出核对

先校验模式要求。`single` 模式必须恰有一条线索，零条或多条均返回 `TRIAGE_INPUT_INVALID`，省略 `leads`。`TRIAGE_EMPTY_SCOPE` 用于输入校验通过后授权范围内无线索的情形。

先确认身份和所有权，再分别评估契合度、意图和资格证据。意图行固定按 `sourceQuality`、`messageSpecificity`、`priorEngagement`、`timingTrigger` 排列。

- `sourceQuality.observed` 填实际渠道，`strength` 优先使用 `triageConfig.sourceWeights[channel]`。无覆盖时，转介绍以及 CN 的 `inbound-call`、`partner` 为 high。表单演示请求为 high，其他表单、活动、入站邮件以及 US 的入站来电或合作伙伴为 med，其余为 low。渠道未知时保留 `not-queried`，以 low 作为合成起点。
- `messageSpecificity.observed` 只能填 `specific`、`generic` 或 `none`。带明确数量、时间或业务需求的询问记为 `specific`，在 `evidenceRefs` 引用留言。没有授权历史记录或时点来源时，对应行标为 `not-queried`。时点信号须有日期且未超过约定期限。
- 从来源强度起算。具体留言或中高强度的既往互动、时点信号，只要有一项成立就加一档，最高为 high。

逐项按配置的资格框架输出。客户明确表达的购买或替换需求、带期限的陈述，可以分别确认为 need 和 timeline，`evidenceRefs` 引用原始留言或已读记录 ID。预算与授权没有直接证据时保持 unknown。团队规模、职务或账户层级不能证明预算或决定权。

先按有效法域的优先级矩阵决定分档，再应用硬性排除、身份警示和配额。命中硬 DQ 时保留原因证据；身份可疑或歧义时进入 hold。低可信身份至多 working；出现已有负责人时，保持当前优先级并建议与负责人协调。无有效路由和已知负责人时返回 `unassigned`。仅当调用者已是负责人时，才可使用 `self` 并把调用者作为目标。只有 P0/P1、身份已验证或可信且无所有权冲突，方可建议 `sales-accepted`。发送消息、写 CRM 和确认 SQL 由下游处理。

跟进期限按线索的有效法域、工作日历和时区，从 `asOf` 计算实际工作时数。P0 默认 4 个工作小时，注意跨休息时段、假日或调休时继续累计，输出带本地时区偏移的 ISO 时间。DQ 和 hold 省略 `slaDueAt`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S025-lead-triage.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S025-lead-triage.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：crm.read、email.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/lead-triage/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/route-lead/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W011 Lead-to-Qualified（矩阵第 17 行）S024 之后；D005 白名单内 Skill。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S025 的行；本文件不复述矩阵。
