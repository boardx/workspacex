---
name: opportunity-update
version: 1.0.3
capability_id: WX-WORK-S029
metadata:
  work:
    stableId: S029
    domain: "Sales"
    riskClass: high
    dependencies:
      required:
        - "crm.read"
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/update-opportunity/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/log-activity/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S029
    inputSchema:
      anyOf:
        - type: object
          properties:
            phase:
              const: plan
            plan:
              type: object
              properties:
                asOf:
                  type: string
                target:
                  type: object
                  properties:
                    opportunityRef:
                      type: string
                    accountName:
                      type: string
                    opportunityName:
                      type: string
                  additionalProperties: false
                  anyOf:
                    - required:
                        - opportunityRef
                    - required:
                        - accountName
                    - required:
                        - opportunityName
                changes:
                  type: array
                  items:
                    type: object
                    properties:
                      field:
                        anyOf:
                          - const: stage
                          - const: closeDate
                          - const: amount
                          - const: nextStep
                          - const: forecastCategory
                          - const: probability
                          - const: contactRole
                          - type: string
                      to:
                        type:
                          - string
                          - number
                          - 'null'
                      currency:
                        type: string
                      contactRef:
                        type: string
                      source:
                        type: object
                        properties:
                          kind:
                            enum:
                              - user-instruction
                              - skill-proposal
                              - call-summary
                              - content-derived
                          skillId:
                            enum:
                              - S028
                              - S030
                              - S031
                              - S032
                              - S034
                          proposalRef:
                            type: string
                          proposedFrom:
                            type:
                              - string
                              - number
                              - 'null'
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
                          - kind
                        additionalProperties: false
                        allOf:
                          - if:
                              properties:
                                kind:
                                  enum:
                                    - skill-proposal
                                    - call-summary
                            then:
                              required:
                                - skillId
                                - evidence
                              properties:
                                evidence:
                                  minItems: 1
                          - if:
                              properties:
                                kind:
                                  const: call-summary
                            then:
                              properties:
                                skillId:
                                  const: S028
                    required:
                      - field
                      - to
                      - source
                    additionalProperties: false
                    allOf:
                      - if:
                          properties:
                            field:
                              const: amount
                        then:
                          required:
                            - currency
                          properties:
                            to:
                              type: number
                              minimum: 0
                            currency:
                              pattern: ^[A-Z]{3}$
                      - if:
                          properties:
                            field:
                              const: closeDate
                        then:
                          properties:
                            to:
                              type: string
                              pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
                      - if:
                          properties:
                            field:
                              const: contactRole
                        then:
                          required:
                            - contactRef
                  minItems: 1
                crmSchema:
                  type: object
                  properties:
                    fields:
                      type: array
                      items:
                        type: object
                        properties:
                          apiName:
                            type: string
                          label:
                            type: string
                          semantic:
                            type: string
                          type:
                            type: string
                          picklist:
                            type: array
                            items:
                              type: string
                          writable:
                            type: boolean
                        required:
                          - apiName
                          - label
                          - type
                        additionalProperties: false
                    stageOrder:
                      type: array
                      items:
                        type: string
                    stageExitCriteria:
                      type: object
                      additionalProperties:
                        type: array
                        items:
                          type: string
                  required:
                    - fields
                  additionalProperties: false
                recordSnapshot:
                  type: object
                  properties:
                    sourceRecordRef:
                      type: string
                    fields:
                      type: object
                      additionalProperties:
                        type:
                          - string
                          - number
                          - 'null'
                    fieldHistory:
                      type: array
                      items:
                        type: object
                        properties:
                          field:
                            type: string
                          changedAt:
                            type: string
                          from: {}
                          to: {}
                        required:
                          - field
                          - changedAt
                          - from
                          - to
                        additionalProperties: false
                  required:
                    - sourceRecordRef
                    - fields
                  additionalProperties: false
                lockedPeriods:
                  type: array
                  items:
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
                thresholds:
                  type: object
                  properties:
                    amountSwingPct:
                      type: number
                      exclusiveMinimum: 0
                    closeSlipRepeat:
                      type: number
                      exclusiveMinimum: 0
                  additionalProperties: false
                runContext:
                  type: object
                  properties:
                    attended:
                      type: boolean
                  required:
                    - attended
                  additionalProperties: false
              required:
                - asOf
                - target
                - changes
                - runContext
              additionalProperties: false
          required:
            - phase
            - plan
          additionalProperties: false
        - type: object
          properties:
            phase:
              const: verify
            verify:
              type: object
              properties:
                changeSetId:
                  type: string
                changeSetDigest:
                  type: string
                effectReceipt:
                  type: object
                  properties:
                    receiptId:
                      type: string
                    perField:
                      type: array
                      items:
                        type: object
                        properties:
                          field:
                            type: string
                          outcome:
                            enum:
                              - written
                              - crm-rejected
                              - precondition-failed
                              - not-attempted
                          crmError:
                            type: object
                            properties:
                              code:
                                type: string
                              message:
                                type: string
                            required:
                              - code
                              - message
                            additionalProperties: false
                          writtenAt:
                            type: string
                        required:
                          - field
                          - outcome
                        additionalProperties: false
                  required:
                    - receiptId
                    - perField
                  additionalProperties: false
              required:
                - changeSetId
                - changeSetDigest
                - effectReceipt
              additionalProperties: false
          required:
            - phase
            - verify
          additionalProperties: false
    outputSchema:
      anyOf:
        - type: object
          properties:
            changeSetId:
              type: string
            changeSetDigest:
              type: string
            target:
              type: object
              properties:
                sourceRecordRef:
                  type: string
                displayName:
                  type: string
                ownerId:
                  type: string
              required:
                - sourceRecordRef
                - displayName
                - ownerId
              additionalProperties: false
            baselineSource:
              enum:
                - crm-read
                - caller-supplied
            baselineReadAt:
              type:
                - string
                - 'null'
            fields:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                  label:
                    type: string
                  before:
                    type: object
                    properties:
                      value:
                        type:
                          - string
                          - number
                          - 'null'
                      state:
                        enum:
                          - value
                          - blank
                          - not-queried
                    required:
                      - value
                      - state
                    additionalProperties: false
                  after:
                    type:
                      - string
                      - number
                      - 'null'
                  currency:
                    type: string
                  contactRef:
                    type: string
                  status:
                    enum:
                      - writable
                      - conflict
                      - stale-proposal
                      - invalid-value
                      - field-not-writable
                      - no-op
                  origin:
                    enum:
                      - user-instruction
                      - skill-proposal
                      - call-summary
                      - content-derived
                  sources:
                    type: array
                    items:
                      type: object
                      properties:
                        kind:
                          type: string
                        skillId:
                          type: string
                        proposalRef:
                          type: string
                        to:
                          type:
                            - string
                            - number
                            - 'null'
                        currency:
                          type: string
                      required:
                        - kind
                        - to
                      additionalProperties: false
                  warnings:
                    type: array
                    items:
                      enum:
                        - W-STAGE-SKIP
                        - W-STAGE-BACK
                        - W-EXIT-UNMET
                        - W-CLOSE-PAST
                        - W-CLOSE-LOCKED-PERIOD
                        - W-CLOSE-SLIP-REPEAT
                        - W-AMT-SWING
                        - W-AMT-CURRENCY
                        - W-CAT-STAGE-MISMATCH
                        - W-CONTENT-ORIGIN
                        - W-REOPEN
                  stageExitChecks:
                    type: array
                    items:
                      type: object
                      properties:
                        criterion:
                          type: string
                        state:
                          enum: [verified, not-met, not-evidenced]
                      required: [criterion, state]
                      additionalProperties: false
                  approval:
                    type: object
                    properties:
                      requires:
                        enum:
                          - per-changeset
                          - per-field
                      unattendedAllowed:
                        type: boolean
                    required:
                      - requires
                      - unattendedAllowed
                    additionalProperties: false
                  precondition:
                    type: object
                    properties:
                      expected:
                        type:
                          - string
                          - number
                          - 'null'
                      baselineReadAt:
                        type: string
                      expectedCurrency:
                        type: string
                    required:
                      - expected
                      - baselineReadAt
                    additionalProperties: false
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
                  - field
                  - label
                  - before
                  - after
                  - status
                  - origin
                  - sources
                  - warnings
                  - approval
                  - evidence
                additionalProperties: false
                allOf:
                  - if:
                      properties:
                        status:
                          const: writable
                    then:
                      required:
                        - precondition
                      properties:
                        before:
                          properties:
                            state:
                              not:
                                const: not-queried
                    else:
                      not:
                        required:
                          - precondition
                  - if:
                      properties:
                        origin:
                          enum:
                            - content-derived
                            - call-summary
                    then:
                      properties:
                        approval:
                          properties:
                            requires:
                              const: per-field
                            unattendedAllowed:
                              const: false
                        warnings:
                          contains:
                            const: W-CONTENT-ORIGIN
            writableCount:
              type: number
            manualChecklist:
              type: array
              items:
                type: object
                properties:
                  recordLink:
                    type: string
                  label:
                    type: string
                  from:
                    type: string
                  to:
                    type: string
                  sourceNote:
                    type: string
                required:
                  - recordLink
                  - label
                  - from
                  - to
                  - sourceNote
                additionalProperties: false
            injectionFlags:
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
            - changeSetId
            - changeSetDigest
            - target
            - baselineSource
            - baselineReadAt
            - fields
            - writableCount
            - manualChecklist
            - injectionFlags
          additionalProperties: false
          if:
            properties:
              baselineSource:
                const: caller-supplied
          then:
            properties:
              writableCount:
                const: 0
              baselineReadAt:
                type: 'null'
              fields:
                items:
                  properties:
                    status:
                      not:
                        const: writable
        - type: object
          properties:
            changeSetId:
              type: string
            receiptId:
              type: string
            perField:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                  result:
                    enum:
                      - applied
                      - rewritten
                      - rejected
                      - precondition-failed
                      - not-attempted
                  requested:
                    type:
                      - string
                      - number
                      - 'null'
                  readBack:
                    anyOf:
                      - type: object
                        properties:
                          value:
                            type:
                              - string
                              - number
                              - 'null'
                          readAt:
                            type: string
                          currency:
                            type: string
                          lastModifiedBy:
                            type: string
                        required:
                          - value
                          - readAt
                        additionalProperties: false
                      - type: 'null'
                  crmError:
                    type: object
                    properties:
                      code:
                        type: string
                      message:
                        type: string
                    required:
                      - code
                      - message
                    additionalProperties: false
                required:
                  - field
                  - result
                  - requested
                  - readBack
                additionalProperties: false
            changedFields:
              type: array
              items:
                type: object
                properties:
                  field:
                    type: string
                  from:
                    type:
                      - string
                      - number
                      - 'null'
                  to:
                    type:
                      - string
                      - number
                      - 'null'
                  fromCurrency:
                    type: string
                  toCurrency:
                    type: string
                required:
                  - field
                  - from
                  - to
                additionalProperties: false
          required:
            - changeSetId
            - receiptId
            - perField
            - changedFields
          additionalProperties: false
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum:
                    - OPP_UPDATE_INPUT_INVALID
                    - OPP_UPDATE_TARGET_NOT_FOUND
                    - OPP_UPDATE_TARGET_AMBIGUOUS
                    - OPP_UPDATE_FIELD_UNMAPPED
                    - OPP_UPDATE_FORBIDDEN
                    - OPP_UPDATE_SOURCE_UNAVAILABLE
                    - OPP_UPDATE_DIGEST_MISMATCH
                    - OPP_UPDATE_RECEIPT_UNVERIFIED
                detail:
                  type: string
                candidates:
                  type: array
                  items:
                    type: object
                    properties:
                      sourceRecordRef:
                        type: string
                      stage:
                        type: [string, 'null']
                      amount:
                        type: [number, 'null']
                      closeDate:
                        type: [string, 'null']
                      currency:
                        type: string
                    required: [sourceRecordRef, stage, amount, closeDate]
                    additionalProperties: false
              required: [code, detail]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 商机更新（S029）

> Work Skill · v2 实体编号 S029 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S029-opportunity-update.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

写前必读当前值，产出 before/after 变更集（只列被请求或被接受的字段），条件写入防止批准等待期间被他人覆盖；写入本身是 Workflow 阶段的外部写效果，经 effect-gateway 执行，不是本 Skill 的依赖。

## 生成可重算的变更摘要

先完成并核实 `target` 和 `fields`。只有已读取 CRM 当前值且状态为 `writable` 的行带写前条件。保持条件中的 `expected` 等于已读原值，`baselineReadAt` 与本次基线一致。`no-op` 行保留在展示字段内，省略其写前条件，不放进人工检查清单。内容来源触发的逐字段确认约束也要在摘要计算前定稿。

在有权限的只读计算环境中，对最终提议运行 `node scripts/digest-change-set.mjs < plan.json`。将脚本输出的 `changeSetDigest`、`changeSetId` 和 `writableCount` 填回提议。摘要包含目标及按字段名排序的可写行，并保留各行的原始审批约束和来源类型。可写字段、目标或写前条件改变时重新计算。无法执行脚本时说明摘要尚未生成，等待可重算结果，不用自造摘要代替。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S029-opportunity-update.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S029-opportunity-update.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：crm.read
- optional：无
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/update-opportunity/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/log-activity/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W013 Meeting-to-Opportunity（矩阵第 19 行）产出变更集；W014（第 20 行）、W015 Weekly Pipeline Review（第 21 行）、W018 Account Expansion（第 24 行）均引用。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S029 的行；本文件不复述矩阵。
