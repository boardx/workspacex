---
name: renewal-radar
version: 1.0.3
capability_id: WX-WORK-S033
metadata:
  work:
    stableId: S033
    domain: "Sales"
    riskClass: low
    dependencies:
      required:
        - "crm.read"
      optional:
        - "mail.search"
        - "chat.search"
        - "tracker.read"
        - "product.usage.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/renewal-radar/SKILL.md"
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
    evalSuiteId: S033
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - radar
            - forecast-overlay
            - account-brief
        scope:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - org
            ownerIds:
              type: array
              items:
                type: string
            teamId:
              type: string
            accountIds:
              type: array
              items:
                type: string
          required:
            - kind
          additionalProperties: false
        asOf:
          type: string
        window:
          type: object
          properties:
            days:
              type: number
          additionalProperties: false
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
        renewalSourceMapping:
          type: object
          properties:
            dateField:
              enum:
                - contract.endDate
                - subscription.termEnd
                - opportunity.closeDate
            amountBasis:
              enum:
                - ARR
                - TCV
            renewalOpportunityType:
              type: string
          required:
            - dateField
            - amountBasis
          additionalProperties: false
        contracts:
          type: array
          items:
            type: object
            properties:
              contractId:
                type: string
              accountId:
                type: string
              ownerId:
                type: string
              segment:
                enum:
                  - enterprise
                  - mid-market
                  - smb
              startDate:
                type: string
              endDate:
                type: string
              amount:
                type:
                  - number
                  - 'null'
              currency:
                type: string
              autoRenew:
                type:
                  - boolean
                  - 'null'
              noticePeriodDays:
                type:
                  - number
                  - 'null'
              termMonths:
                type: number
              isFirstTerm:
                type: boolean
              renewalOpportunityId:
                type: string
              sourceRecordRef:
                type: string
              origin:
                enum:
                  - crm
                  - uploaded
            required:
              - contractId
              - accountId
              - ownerId
              - startDate
              - endDate
              - amount
              - currency
              - autoRenew
              - noticePeriodDays
              - termMonths
              - isFirstTerm
              - sourceRecordRef
              - origin
            additionalProperties: false
        signals:
          type: array
          items:
            type: object
            properties:
              contractId:
                type: string
              kind:
                enum:
                  - no-activity-30d
                  - champion-left
                  - signer-changed
                  - open-escalation
                  - usage-decline
                  - health-red
                  - health-amber
                  - non-renewal-notice-received
                  - price-increase-pending
                  - first-renewal
                  - expansion-in-flight
                  - multi-year-committed
                  - auto-renew-no-notice-window-passed
                  - renewal-reminder-not-sent
              evidenceRef:
                type: string
              observedAt:
                type: string
              untrustedText:
                type: string
            required:
              - contractId
              - kind
              - evidenceRef
              - observedAt
            additionalProperties: false
        healthResults:
          type: array
          items:
            type: object
            properties:
              accountId:
                type: string
              color:
                enum:
                  - green
                  - amber
                  - red
              s035RunRef:
                type: string
            required:
              - accountId
              - color
              - s035RunRef
            additionalProperties: false
        forecastDraftRef:
          type: object
          properties:
            s031RunRef:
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
            deals:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
                    type: string
                  sourceRecordRef:
                    type: string
                  category:
                    type: string
                  amount:
                    anyOf:
                      - type: object
                        properties:
                          amount:
                            type: number
                          currency:
                            type: string
                        required:
                          - amount
                          - currency
                        additionalProperties: false
                      - const: blank
                  originalAmount:
                    type: object
                    properties:
                      amount:
                        type: number
                      currency:
                        type: string
                    required: [amount, currency]
                    additionalProperties: false
                  closeDate:
                    type: string
                  riskLine:
                    type: string
                required:
                  - opportunityId
                  - sourceRecordRef
                  - category
                  - amount
                  - closeDate
                additionalProperties: false
          required:
            - s031RunRef
            - period
            - deals
          additionalProperties: false
        leadDays:
          type: object
          properties:
            internal:
              type: number
            procurementCN:
              type: number
            procurementUS:
              type: number
          additionalProperties: false
        jurisdiction:
          enum:
            - CN
            - US
            - other
        reportingCurrency:
          type: string
        fxRateDate:
          type: string
      required:
        - mode
        - scope
        - asOf
        - contracts
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - radar
            - forecast-overlay
            - account-brief
        asOf:
          type: string
        windowResolved:
          type: object
          properties:
            start:
              type: string
            end:
              type: string
            basis:
              enum:
                - days
                - forecast-period
          required:
            - start
            - end
            - basis
          additionalProperties: false
        scopeVerified:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - org
            ownerIds:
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
            - ownerIds
            - dataOrigin
          additionalProperties: false
        renewals:
          type: array
          items:
            type: object
            properties:
              contractId:
                type: string
              accountId:
                type: string
              ownerId:
                type:
                  - string
                  - 'null'
              sourceRecordRef:
                type: string
              endDate:
                type: string
              noticeDeadline:
                type:
                  - string
                  - 'null'
              actionBy:
                type: string
              actionByBasis:
                enum:
                  - notice-period
                  - procurement-lead
                  - fallback-90d
                  - autorenew-unreliable-earliest
              daysToActionBy:
                type: number
              amount:
                anyOf:
                  - type: object
                    properties:
                      amount:
                        type: number
                      currency:
                        type: string
                    required:
                      - amount
                      - currency
                    additionalProperties: false
                  - const: blank
              originalAmount:
                type: object
                properties:
                  amount:
                    type: number
                  currency:
                    type: string
                required: [amount, currency]
                additionalProperties: false
              noticePeriodDays:
                anyOf:
                  - type: integer
                    minimum: 0
                  - const: unknown
              autoRenew:
                anyOf:
                  - type: boolean
                  - const: unknown
              verdict:
                enum:
                  - at-risk
                  - needs-attention
                  - on-track
                  - insufficient-evidence
              verdictTriggers:
                type: array
                items:
                  enum:
                    - no-activity-30d
                    - champion-left
                    - signer-changed
                    - open-escalation
                    - usage-decline
                    - health-red
                    - health-amber
                    - non-renewal-notice-received
                    - price-increase-pending
                    - first-renewal
                    - expansion-in-flight
                    - multi-year-committed
                    - auto-renew-no-notice-window-passed
                    - renewal-reminder-not-sent
                    - action-deadline-passed
              signals:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - no-activity-30d
                        - champion-left
                        - signer-changed
                        - open-escalation
                        - usage-decline
                        - health-red
                        - health-amber
                        - non-renewal-notice-received
                        - price-increase-pending
                        - first-renewal
                        - expansion-in-flight
                        - multi-year-committed
                        - auto-renew-no-notice-window-passed
                        - renewal-reminder-not-sent
                        - action-deadline-passed
                    state:
                      enum:
                        - present
                        - absent
                        - notVisible
                    evidenceRef:
                      type: string
                    observedAt:
                      type: string
                  required:
                    - kind
                    - state
                  additionalProperties: false
                  if:
                    properties:
                      state:
                        const: present
                  then:
                    required:
                      - evidenceRef
              renewalOpportunityId:
                type:
                  - string
                  - 'null'
              nextAction:
                type: object
                properties:
                  type:
                    enum:
                      - exec-sponsor-touch
                      - success-review
                      - escalation-closeout
                      - send-renewal-quote
                      - confirm-notice-terms
                      - create-renewal-record
                  dueBy:
                    type: string
                  ownerId:
                    type:
                      - string
                      - 'null'
                  rationale:
                    type: string
                required:
                  - type
                  - dueBy
                  - ownerId
                  - rationale
                additionalProperties: false
            required:
              - contractId
              - accountId
              - ownerId
              - sourceRecordRef
              - endDate
              - noticeDeadline
              - actionBy
              - actionByBasis
              - daysToActionBy
              - amount
              - autoRenew
              - verdict
              - verdictTriggers
              - signals
              - renewalOpportunityId
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    verdict:
                      enum:
                        - at-risk
                        - needs-attention
                then:
                  properties:
                    verdictTriggers:
                      minItems: 1
              - if:
                  properties:
                    verdict:
                      const: on-track
                then:
                  properties:
                    signals:
                      contains:
                        properties:
                          state:
                            const: absent
        tiers:
          type: object
          properties:
            atRisk:
              type: object
              properties:
                count:
                  type: number
                amount:
                  type: object
                  properties:
                    amount:
                      type: number
                    currency:
                      type: string
                  required:
                    - amount
                    - currency
                  additionalProperties: false
              required:
                - count
                - amount
              additionalProperties: false
            needsAttention:
              type: object
              properties:
                count:
                  type: number
                amount:
                  type: object
                  properties:
                    amount:
                      type: number
                    currency:
                      type: string
                  required:
                    - amount
                    - currency
                  additionalProperties: false
              required:
                - count
                - amount
              additionalProperties: false
            onTrack:
              type: object
              properties:
                count:
                  type: number
                amount:
                  type: object
                  properties:
                    amount:
                      type: number
                    currency:
                      type: string
                  required:
                    - amount
                    - currency
                  additionalProperties: false
              required:
                - count
                - amount
              additionalProperties: false
            insufficientEvidence:
              type: object
              properties:
                count:
                  type: number
                amount:
                  type: object
                  properties:
                    amount:
                      type: number
                    currency:
                      type: string
                  required:
                    - amount
                    - currency
                  additionalProperties: false
              required:
                - count
                - amount
              additionalProperties: false
          required:
            - atRisk
            - needsAttention
            - onTrack
            - insufficientEvidence
          additionalProperties: false
        grrFloorScenario:
          type: object
          properties:
            renewableArr:
              type: object
              properties:
                amount:
                  type: number
                currency:
                  type: string
              required:
                - amount
                - currency
              additionalProperties: false
            atRiskArr:
              type: object
              properties:
                amount:
                  type: number
                currency:
                  type: string
              required:
                - amount
                - currency
              additionalProperties: false
            grrFloor:
              type: [number, 'null']
              minimum: 0
              maximum: 1
            label:
              const: scenario-not-forecast
          required:
            - renewableArr
            - atRiskArr
            - grrFloor
            - label
          additionalProperties: false
        hygiene:
          type: array
          items:
            type: object
            properties:
              contractId:
                type: string
              flag:
                enum:
                  - no-renewal-record
                  - blank-amount
                  - renewal-close-after-end
                  - amount-basis-mismatch
                  - notice-terms-unknown
                  - owner-missing
                  - renewal-reminder-not-sent
            required:
              - contractId
              - flag
            additionalProperties: false
        forecastOverlay:
          type: object
          properties:
            s031RunRef:
              type: string
            commitConflicts:
              type: array
              items:
                type: object
                properties:
                  contractId:
                    type: string
                  opportunityId:
                    type: string
                  s031Category:
                    type: string
                  s033Verdict:
                    const: at-risk
                required:
                  - contractId
                  - opportunityId
                  - s031Category
                  - s033Verdict
                additionalProperties: false
            missingFromForecast:
              type: array
              items:
                type: object
                properties:
                  contractId:
                    type: string
                  amount:
                    anyOf:
                      - type: object
                        properties:
                          amount:
                            type: number
                          currency:
                            type: string
                        required:
                          - amount
                          - currency
                        additionalProperties: false
                      - const: blank
                required:
                  - contractId
                  - amount
                additionalProperties: false
            amountMismatches:
              type: array
              items:
                type: object
                properties:
                  contractId:
                    type: string
                  opportunityId:
                    type: string
                  contractAmount:
                    type: object
                    properties:
                      amount:
                        type: number
                      currency:
                        type: string
                    required:
                      - amount
                      - currency
                    additionalProperties: false
                  forecastAmount:
                    type: object
                    properties:
                      amount:
                        type: number
                      currency:
                        type: string
                    required:
                      - amount
                      - currency
                    additionalProperties: false
                  diffPct:
                    type: [number, 'null']
                required:
                  - contractId
                  - opportunityId
                  - contractAmount
                  - forecastAmount
                  - diffPct
                additionalProperties: false
          required:
            - s031RunRef
            - commitConflicts
            - missingFromForecast
            - amountMismatches
          additionalProperties: false
        accountBrief:
          type: object
          properties:
            accountId:
              type: string
            termHistory:
              type: array
              items:
                type: object
                properties:
                  start:
                    type: string
                  end:
                    type: string
                  amount:
                    anyOf:
                      - type: object
                        properties:
                          amount:
                            type: number
                          currency:
                            type: string
                        required:
                          - amount
                          - currency
                        additionalProperties: false
                      - const: blank
                required:
                  - start
                  - end
                  - amount
                additionalProperties: false
            paperworkTimeline:
              type: array
              items:
                type: object
                properties:
                  step:
                    type: string
                  dueBy:
                    type: string
                required:
                  - step
                  - dueBy
                additionalProperties: false
          required:
            - accountId
            - termHistory
            - paperworkTimeline
          additionalProperties: false
        proposals:
          type: array
          items:
            type: object
            properties:
              kind:
                enum:
                  - record-fix
                  - create-renewal-record
                  - outreach
              contractId:
                type: string
              payload:
                type: object
                additionalProperties: {}
              evidenceRef:
                type: string
              contentOriginated:
                type: boolean
            required:
              - kind
              - contractId
              - payload
              - evidenceRef
              - contentOriginated
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              contractId:
                type: string
              evidenceRef:
                type: string
              note:
                type: string
            required:
              - contractId
              - evidenceRef
              - note
            additionalProperties: false
        amountBasis:
          enum: [ARR, TCV]
        error:
          type: object
          properties:
            code:
              enum:
                - RENEWAL_SOURCE_MAPPING_MISSING
                - RENEWAL_SCOPE_FORBIDDEN
                - RENEWAL_EMPTY_SCOPE
                - RENEWAL_PERIOD_MISMATCH
                - RENEWAL_FX_MISSING
                - RENEWAL_INPUT_INVALID
            detail:
              type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - mode
            - asOf
            - windowResolved
            - scopeVerified
            - renewals
            - tiers
            - grrFloorScenario
            - hygiene
            - proposals
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
---

# 续约雷达（S033）

> Work Skill · v2 实体编号 S033 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S033-renewal-radar.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

按合同不续约通知期倒排实际决策截止日（而非只看到期日）；默认窗口 120 天、企业客户 180 天；续约卫生检查（无续约商机/金额空/关闭日晚于到期日）；本身只读，写入走人工门。

## 续约动作日核对

按输入的自然日倒排。已知通知期时，先得到 `noticeDeadline = endDate − noticePeriodDays`。明确不自动续约时，用到期日减采购提前期，默认 CN 为 45 天，其余为 30 天。其余合同如缺通知期，保留未知并按到期日提前 90 天。通知期已知时，再减内部提前期，默认 30 天。已核实续约提醒未发送时，取通知期算法和采购算法中更早的动作日。

在有权限的只读计算环境中，逐合同运行 `node scripts/renewal-deadline.mjs < timing.json`。输入核实后的 `endDate`、`asOf`、`noticePeriodDays`、`autoRenew` 及生效的 `jurisdiction`、`leadDays`。未知通知期和自动续约状态分别用 null。仅当有证据确认提醒漏发时设置 `reminderMissed: true`。用脚本的四个结果字段，按 `actionBy` 从早到晚排序，同日按合同 ID 排序。`daysToActionBy` 为动作日减基准日，逾期保留负数。

风险只由有证据的信号触发。未读到相关数据时用 `notVisible`，没有证据证明信号不存在时不要标 `absent`。已过动作日的跟进建议以 `asOf` 为 `dueBy`，同时保留实际的逾期动作日。所有跟进均为提议。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S033-renewal-radar.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S033-renewal-radar.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：crm.read
- optional：mail.search、chat.search、tracker.read、product.usage.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/renewal-radar/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot`（`skills/gtm-enterprise-onboarding/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

W016 Forecast Review（矩阵第 22 行）。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S033 的行；本文件不复述矩阵。
