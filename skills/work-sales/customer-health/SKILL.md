---
name: customer-health
version: 1.0.3
capability_id: WX-WORK-S035
metadata:
  work:
    stableId: S035
    domain: "Sales"
    riskClass: low
    dependencies:
      required:
        - "crm.read"
      optional:
        - "mail.search"
        - "calendar.read"
        - "tracker.read"
        - "product.usage.read"
        - "docs.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/customer-health/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/gtm-enterprise-onboarding/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S035
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - health-check
            - qbr-prep
            - forecast-check
            - expansion-gate
        scope:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - org
            accountIds:
              type: array
              items:
                type: string
              minItems: 1
              maxItems: 200
              uniqueItems: true
          required:
            - kind
            - accountIds
          additionalProperties: false
        asOf:
          type: string
        period:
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
        comparePeriod:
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
        segmentProfile:
          enum:
            - b2b-saas
            - retail-b2b
        accounts:
          type: array
          items:
            type: object
            properties:
              accountId:
                type: string
              ownerId:
                type: string
              csmId:
                type: string
              contractStartDate:
                type: string
              purchasedSeats:
                type:
                  - number
                  - 'null'
              origin:
                enum:
                  - crm
                  - uploaded
              stakeholders:
                type: [array, 'null']
                items:
                  type: object
                  properties:
                    contactRef:
                      type: string
                    role:
                      enum:
                        - champion
                        - exec-sponsor
                        - economic-buyer
                        - user
                    status:
                      enum:
                        - active
                        - left
                        - unknown
                    lastEngagedAt:
                      type:
                        - string
                        - 'null'
                    evidenceRef:
                      type: string
                  required:
                    - contactRef
                    - role
                    - status
                    - lastEngagedAt
                    - evidenceRef
                  additionalProperties: false
              interactions:
                type: [array, 'null']
                items:
                  type: object
                  properties:
                    at:
                      type: string
                    kind:
                      enum:
                        - meeting
                        - email-thread
                    customerReplied:
                      type: boolean
                    evidenceRef:
                      type: string
                  required:
                    - at
                    - kind
                    - customerReplied
                    - evidenceRef
                  additionalProperties: false
              interactionCoverage:
                type: object
                properties:
                  comparable:
                    type: boolean
                  evidenceRef:
                    type: string
                required: [comparable, evidenceRef]
                additionalProperties: false
              channelPlan:
                type: [object, 'null']
                properties:
                  actualOrders:
                    type: number
                  plannedOrders:
                    type: number
                  sellThrough:
                    type: number
                  evidenceRef:
                    type: string
                required: [evidenceRef]
                additionalProperties: false
              successPlan:
                anyOf:
                  - type: object
                    properties:
                      milestones:
                        type: array
                        items:
                          type: object
                          properties:
                            id:
                              type: string
                            title:
                              type: string
                            dueDate:
                              type: string
                            achievedAt:
                              type:
                                - string
                                - 'null'
                            evidenceRef:
                              type: string
                          required:
                            - id
                            - title
                            - dueDate
                            - achievedAt
                            - evidenceRef
                          additionalProperties: false
                    required:
                      - milestones
                    additionalProperties: false
                  - type: 'null'
              tickets:
                anyOf:
                  - type: array
                    items:
                      type: object
                      properties:
                        id:
                          type: string
                        priority:
                          enum:
                            - P1
                            - P2
                            - P3
                            - P4
                        openedAt:
                          type: string
                        closedAt:
                          type:
                            - string
                            - 'null'
                        slaBreached:
                          type: boolean
                        escalationRef:
                          type: string
                      required:
                        - id
                        - priority
                        - openedAt
                        - closedAt
                        - slaBreached
                      additionalProperties: false
                  - type: 'null'
              usage:
                anyOf:
                  - type: object
                    properties:
                      activeSeats:
                        type: number
                      asOf:
                        type: string
                      evidenceRef:
                        type: string
                    required:
                      - activeSeats
                      - asOf
                      - evidenceRef
                    additionalProperties: false
                  - type: 'null'
              receivables:
                anyOf:
                  - type: object
                    properties:
                      overdueDaysMax:
                        type: number
                      evidenceRef:
                        type: string
                    required:
                      - overdueDaysMax
                      - evidenceRef
                    additionalProperties: false
                  - type: 'null'
              contractionThisPeriod:
                type:
                  - boolean
                  - 'null'
              untrustedText:
                type: array
                items:
                  type: object
                  properties:
                    evidenceRef:
                      type: string
                    source:
                      enum:
                        - email
                        - chat
                        - transcript
                    text:
                      type: string
                  required:
                    - evidenceRef
                    - source
                    - text
                  additionalProperties: false
            required:
              - accountId
              - ownerId
              - contractStartDate
              - origin
            additionalProperties: false
        s033RunRef:
          type: string
        s031RunRef:
          type: string
        opportunityAccountMap:
          type: object
          additionalProperties:
            type: string
        priorResultRefs:
          type: object
          additionalProperties:
            type: string
      required:
        - mode
        - scope
        - asOf
        - accounts
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        resultId:
          type: string
        skillVersion:
          type: string
        mode:
          enum:
            - health-check
            - qbr-prep
            - forecast-check
            - expansion-gate
        asOf:
          type: string
        period:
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
        comparePeriod:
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
        scopeVerified:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - org
            accountIds:
              type: array
              items:
                type: string
            droppedAccountIds:
              type: array
              items:
                type: string
            dataOrigin:
              enum:
                - crm
                - caller-supplied
                - mixed
          required:
            - kind
            - accountIds
            - droppedAccountIds
            - dataOrigin
          additionalProperties: false
        accounts:
          type: array
          items:
            type: object
            properties:
              accountId:
                type: string
              lifecycleStage:
                enum:
                  - onboarding
                  - adopted
                  - renewal-window
                  - churned-notice
              overall:
                enum:
                  - green
                  - amber
                  - red
                  - insufficient-evidence
              drivers:
                type: array
                items:
                  enum:
                    - relationship
                    - engagement
                    - commercial
                    - support
                    - value
                maxItems: 2
              evidenceThin:
                const: true
              visibleDimensions:
                type: integer
                minimum: 0
                maximum: 5
              dimensions:
                type: object
                properties:
                  relationship:
                    type: object
                    properties:
                      color:
                        enum:
                          - green
                          - amber
                          - red
                          - not-visible
                      ruleId:
                        type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                      metrics:
                        type: object
                        additionalProperties:
                          type:
                            - number
                            - boolean
                    required:
                      - color
                      - ruleId
                      - evidenceRefs
                    additionalProperties: false
                    if:
                      properties:
                        color:
                          not:
                            const: not-visible
                    then:
                      properties:
                        evidenceRefs:
                          minItems: 1
                  engagement:
                    type: object
                    properties:
                      color:
                        enum:
                          - green
                          - amber
                          - red
                          - not-visible
                      ruleId:
                        type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                      metrics:
                        type: object
                        additionalProperties:
                          type:
                            - number
                            - boolean
                    required:
                      - color
                      - ruleId
                      - evidenceRefs
                    additionalProperties: false
                    if:
                      properties:
                        color:
                          not:
                            const: not-visible
                    then:
                      properties:
                        evidenceRefs:
                          minItems: 1
                  commercial:
                    type: object
                    properties:
                      color:
                        enum:
                          - green
                          - amber
                          - red
                          - not-visible
                      ruleId:
                        type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                      metrics:
                        type: object
                        additionalProperties:
                          type:
                            - number
                            - boolean
                    required:
                      - color
                      - ruleId
                      - evidenceRefs
                    additionalProperties: false
                    if:
                      properties:
                        color:
                          not:
                            const: not-visible
                    then:
                      properties:
                        evidenceRefs:
                          minItems: 1
                  support:
                    type: object
                    properties:
                      color:
                        enum:
                          - green
                          - amber
                          - red
                          - not-visible
                      ruleId:
                        type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                      metrics:
                        type: object
                        additionalProperties:
                          type:
                            - number
                            - boolean
                    required:
                      - color
                      - ruleId
                      - evidenceRefs
                    additionalProperties: false
                    if:
                      properties:
                        color:
                          not:
                            const: not-visible
                    then:
                      properties:
                        evidenceRefs:
                          minItems: 1
                  value:
                    type: object
                    properties:
                      color:
                        enum:
                          - green
                          - amber
                          - red
                          - not-visible
                      ruleId:
                        type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                      metrics:
                        type: object
                        additionalProperties:
                          type:
                            - number
                            - boolean
                    required:
                      - color
                      - ruleId
                      - evidenceRefs
                    additionalProperties: false
                    if:
                      properties:
                        color:
                          not:
                            const: not-visible
                    then:
                      properties:
                        evidenceRefs:
                          minItems: 1
                required:
                  - relationship
                  - engagement
                  - commercial
                  - support
                  - value
                additionalProperties: false
              trend:
                enum:
                  - improved
                  - stable
                  - declined
                  - new
              sharpDecline:
                type: boolean
              expansionReadiness:
                enum:
                  - ready
                  - conditional
                  - blocked
              blockedBy:
                type: array
                items:
                  type: string
              gaps:
                type: array
                items:
                  enum:
                    - no-success-plan
                    - no-stakeholder-map
                    - no-compare-baseline
                    - ticket-source-unreadable
                    - no-s033-ref
                    - no-channel-plan
                    - account-data-invalid
              proposals:
                type: array
                items:
                  type: object
                  properties:
                    type:
                      enum:
                        - multithread-stakeholders
                        - exec-sponsor-touch
                        - re-baseline-success-plan
                        - escalation-closeout
                        - collections-followup
                        - schedule-qbr
                        - update-health-field
                    dimension:
                      type: string
                    ownerId:
                      type: string
                    dueBy:
                      type: string
                    status:
                      const: proposed
                    contentOriginated:
                      type: boolean
                    before:
                      type: string
                    after:
                      type: string
                    evidenceRefs:
                      type: array
                      items:
                        type: string
                  required:
                    - type
                    - dimension
                    - ownerId
                    - dueBy
                    - status
                    - contentOriginated
                    - evidenceRefs
                  additionalProperties: false
              injectionFlags:
                type: array
                items:
                  type: string
              qbrKit:
                type: object
                properties:
                  valueDelivered:
                    type: array
                    items:
                      type: string
                  adoption:
                    type: array
                    items:
                      type: string
                  openItems:
                    type: array
                    items:
                      type: string
                  nextPhaseTopics:
                    type: array
                    items:
                      type: string
                  agenda:
                    type: array
                    items:
                      type: string
                  attendeeRoles:
                    type: array
                    items:
                      type: string
                  citations:
                    type: array
                    items:
                      type: string
                required:
                  - valueDelivered
                  - adoption
                  - openItems
                  - nextPhaseTopics
                  - agenda
                  - attendeeRoles
                  - citations
                additionalProperties: false
            required:
              - accountId
              - lifecycleStage
              - overall
              - drivers
              - visibleDimensions
              - dimensions
              - trend
              - sharpDecline
              - gaps
              - proposals
              - injectionFlags
            additionalProperties: false
            if:
              properties:
                overall:
                  const: green
            then:
              properties:
                visibleDimensions:
                  minimum: 3
                dimensions:
                  properties:
                    relationship:
                      properties:
                        color:
                          enum:
                            - green
                            - not-visible
                    engagement:
                      properties:
                        color:
                          enum:
                            - green
                            - not-visible
                    commercial:
                      properties:
                        color:
                          enum:
                            - green
                            - not-visible
                    support:
                      properties:
                        color:
                          enum:
                            - green
                            - not-visible
                    value:
                      properties:
                        color:
                          enum:
                            - green
                            - not-visible
        rollup:
          type: object
          properties:
            green:
              type: number
            amber:
              type: number
            red:
              type: number
            insufficientEvidence:
              type: number
          required:
            - green
            - amber
            - red
            - insufficientEvidence
          additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - HEALTH_SCOPE_FORBIDDEN
                - HEALTH_EMPTY_SCOPE
                - HEALTH_PERIOD_INVALID
                - HEALTH_RUN_REF_INVALID
                - HEALTH_FORECAST_SCOPE_MISMATCH
                - HEALTH_FORECAST_ACCOUNT_UNRESOLVED
                - HEALTH_SKILL_NOT_INVOKABLE
                - HEALTH_TOO_MANY_ACCOUNTS
            detail:
              type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - resultId
            - skillVersion
            - mode
            - asOf
            - period
            - comparePeriod
            - scopeVerified
            - accounts
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
      if:
        properties:
          mode:
            not:
              const: expansion-gate
      then:
        properties:
          accounts:
            items:
              not:
                anyOf:
                  - required:
                      - expansionReadiness
                  - required:
                      - blockedBy
---

# 客户健康度（S035）

> Work Skill · v2 实体编号 S035 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S035-customer-health.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

五维度（Relationship/Engagement trend/Commercial/Support/Value delivery）确定性合成健康分，只在可读来源里计入信号，否则标 not visible；总评指出驱动维度。

## 可见维度与总评核对

固定输出关系、参与度、商业、支持与价值兑现五个维度。每个可见维度须引用实际可读取的证据，缺失或不可读时标为 `not-visible`。在 `gaps` 逐项说明缺口，例如缺关系图、成功计划、工单来源或 S033 续约引用。单一来源中的互动记录只能证明参与度维度可见，不能替代其他维度的证据。

把已核实的 `dimensions` 和 `lifecycleStage` 交给只读脚本 `node scripts/compose-health.mjs < health-input.json`。采用脚本生成的 `overall`、`drivers`、`visibleDimensions` 和适用的 `evidenceThin`。总评顺序为已确认流失通知、有证据的红色、少于三个可见维度、黄色、绿色。缺少证据时保留 `insufficient-evidence`，驱动为空，该账户不进入续约健康颜色投影。扩张就绪字段只出现在契约指定的适用模式。每条 `proposal` 必须关联本报告中已有证据引用的维度，并保持 `proposed` 状态；没有合适证据时输出空建议数组。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S035-customer-health.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S035-customer-health.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：crm.read
- optional：mail.search、calendar.read、tracker.read、product.usage.read、docs.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/customer-health/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot`（`skills/gtm-enterprise-onboarding/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

W016 Forecast Review（矩阵第 22 行）、W017（不在第一阶段清单，不实现）、W018 Account Expansion（第 24 行）均引用。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S035 的行；本文件不复述矩阵。
