---
name: forecasting
version: 1.0.4
capability_id: WX-WORK-S031
metadata:
  work:
    stableId: S031
    domain: "Sales"
    riskClass: low
    dependencies:
      required: []
      optional:
        - "crm.read"
        - "sandbox.exec"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/forecast/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/deal-slip-scenario/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S031
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - rollup
            - deal-impact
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
          required:
            - kind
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
            month:
              type: number
            start:
              type: string
            end:
              type: string
          required:
            - fiscalYear
            - start
            - end
          additionalProperties: false
        amountField:
          type: string
        currency:
          type: string
        fxRateDate:
          type: string
        categorySource:
          enum:
            - native-field
            - stage-mapping
        stageToCategory:
          type: object
          additionalProperties:
            enum:
              - commit
              - best-case
              - pipeline
              - omitted
        opportunities:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              ownerId:
                type: string
              accountId:
                type: string
              segment:
                type: string
              stage:
                type: string
              forecastCategory:
                type: string
              amount:
                type:
                  - number
                  - 'null'
              currency:
                type: string
              closeDate:
                type: string
              status:
                enum:
                  - open
                  - won
                  - lost
              nextStep:
                type: string
              lastActivityAt:
                type: string
              closeDateChangeCount:
                type: number
              sourceRecordRef:
                type: string
            required:
              - opportunityId
              - ownerId
              - accountId
              - stage
              - amount
              - currency
              - closeDate
              - status
              - sourceRecordRef
            additionalProperties: false
        history:
          type: object
          properties:
            stageWinRates:
              type: array
              items:
                type: object
                properties:
                  stage:
                    type: string
                  segment:
                    type: string
                  winRate:
                    type: number
                    minimum: 0
                    maximum: 1
                  sampleSize:
                    type: number
                  windowPeriods:
                    type: number
                required:
                  - stage
                  - winRate
                  - sampleSize
                  - windowPeriods
                additionalProperties: false
          required:
            - stageWinRates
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
                  category:
                    type: string
                  amount:
                    type:
                      - number
                      - 'null'
                  currency:
                    type: string
                  closeDate:
                    type: string
                required:
                  - opportunityId
                  - category
                  - amount
                  - closeDate
                additionalProperties: false
          required:
            - snapshotId
            - takenAt
            - opportunities
          additionalProperties: false
        priorSubmissions:
          type: array
          items:
            type: object
            properties:
              period:
                type: string
              submittedCommit:
                type: number
              actual:
                type: number
            required:
              - period
              - submittedCommit
              - actual
            additionalProperties: false
        quota:
          type: number
        tolerancePct:
          type: number
        changedOpportunityId:
          type: string
        jurisdiction:
          enum:
            - CN
            - US
            - other
      required:
        - mode
        - scope
        - period
        - currency
        - categorySource
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - rollup
            - deal-impact
        scopeVerified:
          type: object
          properties:
            kind:
              enum:
                - self
                - team
                - org
                - caller-supplied
            narrowedFrom:
              enum: [self, team, org]
            ownerIds:
              type: array
              items:
                type: string
          required:
            - kind
            - ownerIds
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
            month:
              type: number
            start:
              type: string
            end:
              type: string
          required:
            - fiscalYear
            - start
            - end
          additionalProperties: false
        currency:
          type: string
        amountBasis:
          type: string
        amountBasisNote:
          type: string
        fxRateDate:
          type: string
        categorySource:
          enum:
            - native-field
            - stage-mapping
        numbers:
          type: object
          properties:
            closedWon:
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
            commit:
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
            bestCase:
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
            pipeline:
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
            counts:
              type: object
              properties:
                closedWon:
                  type: number
                commit:
                  type: number
                bestCase:
                  type: number
                pipeline:
                  type: number
              required:
                - closedWon
                - commit
                - bestCase
                - pipeline
              additionalProperties: false
          required:
            - closedWon
            - commit
            - bestCase
            - pipeline
            - counts
          additionalProperties: false
        weighted:
          type: object
          properties:
            expected:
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
            excludedForInsufficientHistory:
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
            stagesWithoutRate:
              type: array
              items:
                type: string
          required:
            - expected
            - excludedForInsufficientHistory
            - stagesWithoutRate
          additionalProperties: false
        judgmentGap:
          type: object
          properties:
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
            pct:
              type: [number, 'null']
            topContributors:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
                    type: string
                  reason:
                    type: string
                required:
                  - opportunityId
                  - reason
                additionalProperties: false
          required:
            - amount
            - pct
            - topContributors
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
        delta:
          type: object
          properties:
            priorSnapshotId:
              type: string
            changes:
              type: array
              items:
                type: object
                properties:
                  opportunityId:
                    type: string
                  kind:
                    enum:
                      - moved-up
                      - moved-down
                      - slipped-out
                      - added
                      - won
                      - lost
                      - missing-from-source
                      - amount-changed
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
                  - opportunityId
                  - kind
                  - amount
                additionalProperties: false
            bridge:
              type: object
              properties:
                priorCommit:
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
                netChange:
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
                currentCommit:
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
                balanced:
                  const: true
              required:
                - priorCommit
                - netChange
                - currentCommit
                - balanced
              additionalProperties: false
          required:
            - priorSnapshotId
            - changes
            - bridge
          additionalProperties: false
        coverage:
          type: object
          properties:
            quota:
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
            gapToTarget:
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
            coverageRatio:
              anyOf:
                - type: number
                - const: target-met
          required:
            - quota
            - gapToTarget
            - coverageRatio
          additionalProperties: false
        calibrationNote:
          type: object
          properties:
            bias:
              type: number
            mape:
              type: number
            periods:
              type: number
          required:
            - bias
            - mape
            - periods
          additionalProperties: false
        categoryChangeProposals:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              from:
                type: string
              to:
                type: string
              evidence:
                type: string
            required:
              - opportunityId
              - from
              - to
              - evidence
            additionalProperties: false
        excluded:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              reason:
                enum:
                  - out-of-period
                  - lost
                  - blank-amount
            required:
              - opportunityId
              - reason
            additionalProperties: false
        hygieneFlags:
          type: array
          items:
            type: object
            properties:
              opportunityId:
                type: string
              flag:
                enum:
                  - past-due
                  - no-next-step
                  - stale-activity
                  - blank-amount
            required:
              - opportunityId
              - flag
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
              note:
                type: string
            required:
              - opportunityId
              - field
              - note
            additionalProperties: false
        dealImpact:
          type: object
          properties:
            opportunityId:
              type: string
            before:
              type: object
              properties:
                commit:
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
                bestCase:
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
                pipeline:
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
                - commit
                - bestCase
                - pipeline
              additionalProperties: false
            after:
              type: object
              properties:
                commit:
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
                bestCase:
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
                pipeline:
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
                - commit
                - bestCase
                - pipeline
              additionalProperties: false
          required:
            - opportunityId
            - before
            - after
          additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - FORECAST_AMOUNT_BASIS_UNSET
                - FORECAST_CATEGORY_MAPPING_MISSING
                - FORECAST_SCOPE_FORBIDDEN
                - FORECAST_EMPTY_SCOPE
                - FORECAST_BRIDGE_UNBALANCED
                - FORECAST_FX_MISSING
                - FORECAST_INPUT_INVALID
                - FORECAST_SOURCE_UNAVAILABLE
            detail:
              type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - mode
            - scopeVerified
            - period
            - currency
            - amountBasis
            - categorySource
            - numbers
            - weighted
            - judgmentGap
            - deals
            - categoryChangeProposals
            - excluded
            - hygieneFlags
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
      if:
        required: [mode]
        properties:
          mode:
            const: deal-impact
      then:
        required:
          - dealImpact
---

# 预测汇总（S031）

> Work Skill · v2 实体编号 S031 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S031-forecasting.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

四桶（Closed Won/Commit/Best Case/Pipeline）汇总，优先用 CRM 原生预测类别字段而非按阶段推断，与上次快照做 diff；导出中消失的单子不得假定已赢；提交动作不在本 Skill 内。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S031-forecasting.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S031-forecasting.md` 「输出契约」一节

在金额口径和币种固定后，先把每条有效商机唯一归入原生类别，再从 Closed Won 向上逐层累加。

- `numbers.closedWon` 汇总 Closed Won。
- `numbers.commit` 加上 Commit。
- `numbers.bestCase` 再加 Best Case。
- `numbers.pipeline` 再加 Pipeline。`numbers.counts` 逐档累计，与相同档位的金额用同一组有效商机。Best Case 的数量包含 Closed Won、Commit 和 Best Case，Pipeline 的数量包含四档。输出前按 `deals` 的类别重算各档数量，核对没有把新增一档的数量填作累计数。

逐单 `deals[].category` 使用机器键 `closed-won`、`commit`、`best-case`、`pipeline` 或 `omitted`。即使 CRM 给的是标题格式，也要保留归一后的机器键，让逐单明细能重算汇总。

`weighted.expected.amount` 从 Closed Won 金额开始，再加有合格历史赢单率的开放商机加权金额。缺少合格历史率时仍保留 Closed Won，不给开放商机猜测赢单率。`judgmentGap.amount.amount` 等于 Commit 累计金额减去加权预测；`judgmentGap.pct` 用这个差额除以加权预测并乘 100。加权预测和差额均为零时填 0，仅加权预测为零时填 null。

输出 `delta` 前先核对上一次快照。只有存在可读取且口径匹配的上一快照时才输出 `delta`，并写入该快照的实际 `priorSnapshotId`。本轮无上一快照时，省略整个 `delta` 字段。

## 依赖（能力分类，ADR-120）

- required：无
- optional：crm.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/forecast/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/deal-slip-scenario/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W015 Weekly Pipeline Review（矩阵第 21 行）、W016 Forecast Review（第 22 行）首位。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S031 的行；本文件不复述矩阵。
