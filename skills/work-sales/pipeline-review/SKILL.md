---
name: pipeline-review
version: 1.0.4
capability_id: WX-WORK-S030
metadata:
  work:
    stableId: S030
    domain: "Sales"
    riskClass: low
    dependencies:
      required: []
      optional:
        - "crm.read"
        - "docs.read"
        - "email.read"
        - "sandbox.exec"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/pipeline-review/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/deal-review/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S030
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - weekly
            - forecast-challenge
        asOf:
          type: string
        window:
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
        period:
          type: object
          properties:
            fiscalYear:
              type: number
            quarter:
              enum:
                - 1
                - 2
                - 3
                - 4
            start:
              type: string
            end:
              type: string
          required:
            - fiscalYear
            - start
            - end
          additionalProperties: false
        scope:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - org
                - record-set
            teamId:
              type: string
            ownerIds:
              type: array
              items:
                type: string
            recordIds:
              type: array
              items:
                type: string
          required:
            - kind
          additionalProperties: false
          if:
            properties:
              kind:
                const: record-set
          then:
            required:
              - recordIds
            properties:
              recordIds:
                minItems: 1
        stageModel:
          type: object
          properties:
            stages:
              type: array
              items:
                type: object
                properties:
                  name:
                    type: string
                  order:
                    type: number
                  terminal:
                    enum:
                      - won
                      - lost
                  procurementRegime:
                    enum:
                      - public-tender
                      - standard
                  exitCriteria:
                    type: array
                    items:
                      type: object
                      properties:
                        id:
                          type: string
                        label:
                          type: string
                        evidenceKind:
                          enum:
                            - field
                            - document
                            - meeting-note
                            - email
                        field:
                          type: string
                      required:
                        - id
                        - label
                        - evidenceKind
                      additionalProperties: false
                required:
                  - name
                  - order
                  - exitCriteria
                additionalProperties: false
            qualificationFramework:
              type: object
              properties:
                name:
                  enum:
                    - MEDDICC
                    - BANT
                    - custom
                elements:
                  type: array
                  items:
                    type: object
                    properties:
                      id:
                        type: string
                      label:
                        type: string
                    required:
                      - id
                      - label
                    additionalProperties: false
              required:
                - name
                - elements
              additionalProperties: false
          required:
            - stages
          additionalProperties: false
        opportunities:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              sourceRecordRef:
                type: string
              ownerId:
                type: string
              accountId:
                type: string
              stage:
                type: string
              amount:
                type:
                  - number
                  - 'null'
              currency:
                type: string
              closeDate:
                type: string
              createdAt:
                type: string
              status:
                enum:
                  - open
                  - won
                  - lost
              stageHistory:
                type: array
                items:
                  type: object
                  properties:
                    stage:
                      type: string
                    enteredAt:
                      type: string
                  required:
                    - stage
                    - enteredAt
                  additionalProperties: false
              closeDateHistory:
                type: array
                items:
                  type: object
                  properties:
                    changedAt:
                      type: string
                    from:
                      type: string
                    to:
                      type: string
                  required:
                    - changedAt
                    - from
                    - to
                  additionalProperties: false
              closeDateChangeCount:
                type: number
              lastActivityAt:
                type: string
              nextStep:
                type: string
              contactRoles:
                type: array
                items:
                  type: object
                  properties:
                    contactRef:
                      type: string
                    role:
                      type: string
                  required:
                    - contactRef
                  additionalProperties: false
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    criterionId:
                      type: string
                    ref:
                      type: string
                    excerpt:
                      type: string
                    observedAt:
                      type: string
                  required:
                    - criterionId
                    - ref
                    - excerpt
                    - observedAt
                  additionalProperties: false
            required:
              - opportunityId
              - sourceRecordRef
              - ownerId
              - accountId
              - stage
              - amount
              - currency
              - closeDate
              - createdAt
              - status
            additionalProperties: false
        priorSnapshot:
          type: object
          properties:
            snapshotId:
              type: string
            takenAt:
              type: string
            opportunities:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
                    type: string
                  stage:
                    type: string
                  closeDate:
                    type: string
                  amount:
                    type:
                      - number
                      - 'null'
                required:
                  - opportunityId
                  - stage
                  - closeDate
                  - amount
                additionalProperties: false
          required:
            - snapshotId
            - takenAt
            - opportunities
          additionalProperties: false
        closedHistory:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              stageHistory:
                type: array
                items:
                  type: object
                  properties:
                    stage:
                      type: string
                    enteredAt:
                      type: string
                  required:
                    - stage
                    - enteredAt
                  additionalProperties: false
              outcome:
                enum:
                  - won
                  - lost
              amount:
                type:
                  - number
                  - 'null'
              closedAt:
                type: string
              currency:
                type: string
            required:
              - opportunityId
              - stageHistory
              - outcome
              - amount
              - closedAt
            additionalProperties: false
        baseline:
          type: object
          properties:
            stageMedianDays:
              type: object
              additionalProperties:
                type: object
                properties:
                  median:
                    type: number
                  n:
                    type: number
                required:
                  - median
                  - n
                additionalProperties: false
          additionalProperties: false
        hygieneReport:
          type: object
          properties:
            reportRef:
              type: string
            recordVerdicts:
              type: array
              items:
                type: object
                properties:
                  sourceRecordRef:
                    type: string
                  verdict:
                    enum:
                      - usable
                      - usable-with-caveats
                      - quarantine
                  ruleIds:
                    type: array
                    items:
                      type: string
                required:
                  - sourceRecordRef
                  - verdict
                  - ruleIds
                additionalProperties: false
          required:
            - reportRef
            - recordVerdicts
          additionalProperties: false
        forecastDraft:
          type: object
          properties:
            draftRef:
              type: string
            deals:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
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
                required:
                  - opportunityId
                  - category
                  - amount
                additionalProperties: false
          required:
            - draftRef
            - deals
          additionalProperties: false
        evidenceFreshDays:
          type: number
        focusLimit:
          type: integer
          minimum: 1
          maximum: 25
        jurisdiction:
          enum:
            - CN
            - US
            - other
      required:
        - mode
        - asOf
        - scope
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - weekly
            - forecast-challenge
        asOf:
          type: string
        asOfSource:
          enum:
            - input
            - upload-max-date
        window:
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
                - record-set
                - caller-supplied
            ownerIds:
              type: array
              items:
                type: string
            narrowedFrom:
              type: string
          required:
            - kind
            - ownerIds
          additionalProperties: false
        dataSources:
          type: object
          properties:
            opportunities:
              enum:
                - crm.read
                - caller-supplied
            snapshot:
              enum:
                - provided
                - absent
            closedHistory:
              enum:
                - provided
                - absent
            hygieneReportRef:
              type: string
            forecastDraftRef:
              type: string
          required:
            - opportunities
            - snapshot
            - closedHistory
          additionalProperties: false
        stageFlow:
          type: array
          items:
            type: object
            properties:
              stage:
                type: string
              order:
                type: number
              count:
                type: number
              amount:
                type: array
                items:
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
              blankAmountCount:
                type: number
              daysInStage:
                type: object
                properties:
                  p50:
                    type:
                      - number
                      - 'null'
                  p90:
                    type:
                      - number
                      - 'null'
                  basis:
                    enum:
                      - stage-entry
                      - created-date
                      - mixed-split
                  byBasis:
                    type: object
                    properties:
                      stage-entry: &agePercentiles
                        type: object
                        properties:
                          p50:
                            type: [number, 'null']
                          p90:
                            type: [number, 'null']
                        required: [p50, p90]
                        additionalProperties: false
                      created-date: *agePercentiles
                    required: [stage-entry, created-date]
                    additionalProperties: false
                required:
                  - p50
                  - p90
                  - basis
                additionalProperties: false
              enteredInWindow:
                type: number
              exitedInWindow:
                type: number
              bottleneckAmountShare:
                type:
                  - number
                  - 'null'
            required:
              - stage
              - order
              - count
              - amount
              - blankAmountCount
              - daysInStage
              - enteredInWindow
              - exitedInWindow
              - bottleneckAmountShare
            additionalProperties: false
        conversion:
          type: object
          properties:
            transitions:
              type: array
              items:
                type: object
                properties:
                  from:
                    type: string
                  to:
                    type: string
                  rate:
                    type:
                      - number
                      - 'null'
                  sampleSize:
                    type: number
                  medianDays:
                    type:
                      - number
                      - 'null'
                  status:
                    enum:
                      - ok
                      - insufficient-history
                required:
                  - from
                  - to
                  - rate
                  - sampleSize
                  - medianDays
                  - status
                additionalProperties: false
                if:
                  properties:
                    rate:
                      type: number
                then:
                  properties:
                    sampleSize:
                      minimum: 20
            velocity:
              type: object
              properties:
                openCount:
                  type: number
                avgWonAmount:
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
                    - type: 'null'
                winRate:
                  type:
                    - number
                    - 'null'
                avgCycleDays:
                  type:
                    - number
                    - 'null'
                perDay:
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
                    - type: 'null'
              required:
                - openCount
                - avgWonAmount
                - winRate
                - avgCycleDays
                - perDay
              additionalProperties: false
          required:
            - transitions
            - velocity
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
              ownerId:
                type: string
              stage:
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
              closeDate:
                type: string
              movement:
                enum:
                  - advancing
                  - steady
                  - stalled
                  - slipping
                  - regressed
                  - insufficient-data
              movementBasis:
                type: array
                items:
                  type: string
              agingBasis:
                enum:
                  - stage-entry
                  - created-date
              criteria:
                type: array
                items:
                  type: object
                  properties:
                    criterionId:
                      type: string
                    state:
                      enum:
                        - confirmed
                        - assumed
                        - unknown
                    evidenceRef:
                      type: string
                    excerpt:
                      type: string
                  required:
                    - criterionId
                    - state
                  additionalProperties: false
                  if:
                    properties:
                      state:
                        const: confirmed
                  then:
                    required:
                      - evidenceRef
                      - excerpt
                    properties:
                      evidenceRef:
                        minLength: 1
                      excerpt:
                        minLength: 1
              evidenceGap:
                type: array
                items:
                  type: string
              lastActivityAt:
                type: string
              hygieneVerdict:
                type: object
                properties:
                  verdict:
                    enum:
                      - usable
                      - usable-with-caveats
                      - quarantine
                  ruleIds:
                    type: array
                    items:
                      type: string
                required:
                  - verdict
                  - ruleIds
                additionalProperties: false
            required:
              - opportunityId
              - sourceRecordRef
              - ownerId
              - stage
              - amount
              - closeDate
              - movement
              - movementBasis
              - agingBasis
              - criteria
              - evidenceGap
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    movement:
                      const: advancing
                then:
                  properties:
                    criteria:
                      contains:
                        properties:
                          state:
                            const: confirmed
              - if:
                  properties:
                    movement:
                      const: stalled
                then:
                  properties:
                    movementBasis:
                      contains:
                        const: stage-claim-unsupported
        stageMoves:
          type: object
          properties:
            matrix:
              type: array
              items:
                type: object
                properties:
                  from:
                    type: string
                  to:
                    type: string
                  count:
                    type: number
                  amount:
                    type: [object, 'null']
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
                  - from
                  - to
                  - count
                  - amount
                additionalProperties: false
            added:
              type: array
              items:
                type: string
            closedWon:
              type: array
              items:
                type: string
            closedLost:
              type: array
              items:
                type: string
            missingFromSource:
              type: array
              items:
                type: string
          required:
            - matrix
            - added
            - closedWon
            - closedLost
            - missingFromSource
          additionalProperties: false
        focusList:
          type: array
          items:
            type: object
            properties:
              rank:
                type: number
              opportunityId:
                type: string
              why:
                type: array
                items:
                  type: string
              nextAction:
                type: string
              handoffSkill:
                enum:
                  - S029
                  - S032
                  - S034
            required:
              - rank
              - opportunityId
              - why
              - nextAction
            additionalProperties: false
        challenges:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              forecastCategory:
                type: string
              kind:
                enum:
                  - movement-contradicts-category
                  - evidence-gap
                  - aging-created-date
                  - hygiene-quarantine
                  - not-in-review-set
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    ref:
                      type: string
                    excerpt:
                      type: string
                  required:
                    - ref
                    - excerpt
                  additionalProperties: false
              evidenceNeededToHold:
                type: array
                items:
                  type: string
              suggestedDiscussion:
                type: string
            required:
              - opportunityId
              - forecastCategory
              - kind
              - evidence
              - evidenceNeededToHold
              - suggestedDiscussion
            additionalProperties: false
        changeProposals:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              field:
                enum:
                  - stage
                  - closeDate
              from:
                type: string
              to:
                anyOf:
                  - type: string
                  - const: needs-owner-input
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    ref:
                      type: string
                    excerpt:
                      type: string
                  required:
                    - ref
                    - excerpt
                  additionalProperties: false
            required:
              - opportunityId
              - field
              - from
              - to
              - evidence
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              field:
                type: string
              excerpt:
                type: string
            required:
              - opportunityId
              - field
              - excerpt
            additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - PIPELINE_INPUT_INVALID
                - PIPELINE_STAGE_ORDER_UNKNOWN
                - PIPELINE_SCOPE_FORBIDDEN
                - PIPELINE_EMPTY_SCOPE
                - PIPELINE_SOURCE_UNAVAILABLE
                - PIPELINE_FORECAST_DRAFT_MISSING
                - PIPELINE_FX_MISSING
            detail:
              type: string
            fields:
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
            - window
            - scopeVerified
            - dataSources
            - stageFlow
            - deals
            - focusList
            - changeProposals
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
      if:
        required: [mode]
        properties:
          mode:
            const: forecast-challenge
      then:
        required:
          - challenges
      else:
        not:
          required:
            - challenges
---

# 管道审阅（S030）

> Work Skill · v2 实体编号 S030 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S030-pipeline-review.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

按组织自有阶段名汇总管道、用阶段进入历史算停留时长（无历史退回创建日期并说明）、用近两季已关闭商机做转化基线；资格框架逐要素标 confirmed/assumed/unknown 并各带引用。

判断阶段变化前，先独立确定窗口起点的阶段和关闭日期。阶段优先取同一商机的上期快照，否则取 `enteredAt <= window.start` 的最后一条阶段记录。若阶段历史都在窗口内开始，取首条并记录 `created-in-window`。缺少快照和阶段历史时返回 `insufficient-data`。以阶段历史作为依据时，在 `movementBasis` 保留 `basis:stage-history`。

关闭日期从上期快照或同一商机的关闭日期历史确定。没有起点关闭日期且没有日期历史时，在 `movementBasis` 加入 `slip-undeterminable`，继续按阶段判断。已知的起点与当前阶段相同，且未命中有证据的延期规则时，返回 `steady`。只有已知阶段确实前移，才判断是否有退出证据支撑。累计停留时长和资格证据缺口不能单独把 `steady` 改为 `stalled`。

阶段字段前移后，只有至少一个被跨越阶段的退出条件有可引用的 `confirmed` 证据，才能标记 `advancing`。没有这类证据的前移用 `stalled`，并在 `movementBasis` 加入 `stage-claim-unsupported`。到期日和活动活跃度分别记录，不替代阶段证据。每条已确认条件保留证据 ID 及对应引文。

从定稿的 `deals` 重算 `stageFlow`：每阶段一行，阶段行数合计等于商机数；空金额单独计数，其余金额按原币种求和。两种阶段停留时长来源并存时用 `mixed-split` 分开列示，总体 P50/P90 填 `null`。

从停滞、倒退、延期、缺证据或有已核对过期活动标记的商机中生成 `focusList`。只有输入明确提供 `period` 时才以该期间内到期优先；用于判断阶段变化的 `window` 不用于此排序。剩余顺序为非空金额优先、币种升序和同币种金额降序、证据缺口数量降序、稳定商机 ID 升序。按排序取前 `focusLimit` 条（默认 10），名次从 1 连续编号。

使用确定性评审结果时，按商机 ID 保留参与排序和入选的原字段，尤其是 `movement`、`evidenceGap`、`hygieneVerdict`、`amount` 和 `closeDate`。只有先更新商机明细并重新计算清单，才能更改这些字段。没有证据缺口时用空数组，不能把待补的一般背景自行当成当前阶段的退出条件缺口。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S030-pipeline-review.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S030-pipeline-review.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：crm.read、docs.read、email.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/pipeline-review/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/deal-review/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）

## 使用本 Skill 的 Workflow

W015 Weekly Pipeline Review（矩阵第 21 行）首位。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S030 的行；本文件不复述矩阵。
