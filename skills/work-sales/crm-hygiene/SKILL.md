---
name: crm-hygiene
version: 1.0.3
capability_id: WX-WORK-S034
metadata:
  work:
    stableId: S034
    domain: "Sales"
    riskClass: low
    dependencies:
      required: []
      optional:
        - "crm.read"
        - "docs.read"
        - "email.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/crm-hygiene-check/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/update-opportunity/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S034
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - lead-gate
            - pipeline-audit
        asOf:
          type: string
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
        records:
          type: array
          items:
            type: object
            properties:
              recordType:
                enum:
                  - lead
                  - contact
                  - opportunity
              sourceRecordRef:
                type: string
              ownerId:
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
                  required:
                    - field
                    - changedAt
                  additionalProperties: false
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
            required:
              - recordType
              - sourceRecordRef
              - ownerId
              - fields
            additionalProperties: false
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
                  type:
                    type: string
                  semantic:
                    type: string
                  picklist:
                    type: array
                    items:
                      type: string
                required:
                  - apiName
                  - label
                  - type
                additionalProperties: false
            stageRequiredFields:
              type: object
              additionalProperties:
                type: array
                items:
                  type: string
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
          required:
            - fields
          additionalProperties: false
        thresholds:
          type: object
          properties:
            activityStaleDays:
              type: number
              exclusiveMinimum: 0
            nextStepStaleDays:
              type: number
              exclusiveMinimum: 0
            stuckMultiplier:
              type: number
              exclusiveMinimum: 0
            closeUnmovedDays:
              type: number
              exclusiveMinimum: 0
          additionalProperties: false
        jurisdiction:
          enum:
            - CN
            - US
            - mixed
        previousReportRef:
          type: string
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
            - lead-gate
            - pipeline-audit
        asOf:
          type: string
        asOfSource:
          enum:
            - input
            - upload-max-date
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
            narrowedFrom:
              type: string
          required:
            - kind
          additionalProperties: false
        coverage:
          type: object
          properties:
            recordsAudited:
              type: number
            rulesRun:
              type: array
              items:
                type: string
            rulesSkipped:
              type: array
              items:
                type: object
                properties:
                  rule:
                    type: string
                  reason:
                    enum:
                      - not-queried
                      - insufficient-history
                      - capability-missing
                required:
                  - rule
                  - reason
                additionalProperties: false
          required:
            - recordsAudited
            - rulesRun
            - rulesSkipped
          additionalProperties: false
        findings:
          type: array
          items:
            type: object
            properties:
              sourceRecordRef:
                type: string
              ownerId:
                type: string
              rule:
                type: string
              severity:
                enum:
                  - critical
                  - attention
                  - info
              observed:
                type: object
                properties:
                  field:
                    type: string
                  value:
                    type:
                      - string
                      - number
                      - 'null'
                  state:
                    enum:
                      - blank
                      - value
                required:
                  - field
                  - value
                  - state
                additionalProperties: false
              detail:
                type: string
            required:
              - sourceRecordRef
              - ownerId
              - rule
              - severity
              - observed
              - detail
            additionalProperties: false
        duplicateClusters:
          type: array
          items:
            type: object
            properties:
              clusterId:
                type: string
              members:
                type: array
                items:
                  type: string
              matchBasis:
                type: array
                items:
                  type: string
              confidence:
                enum:
                  - exact-key
                  - strong
                  - weak
            required:
              - clusterId
              - members
              - matchBasis
              - confidence
            additionalProperties: false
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
        fixProposals:
          type: array
          items:
            type: object
            properties:
              sourceRecordRef:
                type: string
              field:
                type: string
              from:
                type:
                  - string
                  - number
                  - 'null'
              to:
                anyOf:
                  - type: string
                  - type: number
                  - const: needs-owner-input
              basis:
                enum:
                  - rule-derived
                  - content-derived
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
              - sourceRecordRef
              - field
              - from
              - to
              - basis
              - evidence
            additionalProperties: false
        mergeProposals:
          type: array
          items:
            type: object
            properties:
              clusterId:
                type: string
              survivorRef:
                type: string
              reason:
                type: string
            required:
              - clusterId
              - survivorRef
              - reason
            additionalProperties: false
        summary:
          type: object
          properties:
            critical:
              type: number
            attention:
              type: number
            clean:
              type: number
            byRule:
              type: object
              additionalProperties:
                type: number
            byOwner:
              type: object
              additionalProperties:
                type: number
          required:
            - critical
            - attention
            - clean
            - byRule
            - byOwner
          additionalProperties: false
        trend:
          type: object
          properties:
            newIssues:
              type: number
            resolved:
              type: number
            persisting:
              type: array
              items:
                type: object
                properties:
                  sourceRecordRef:
                    type: string
                  rule:
                    type: string
                  weeks:
                    type: number
                required:
                  - sourceRecordRef
                  - rule
                  - weeks
                additionalProperties: false
          required:
            - newIssues
            - resolved
            - persisting
          additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              sourceRecordRef:
                type: string
              field:
                type: string
              excerpt:
                type: string
            required:
              - sourceRecordRef
              - field
              - excerpt
            additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - HYGIENE_INPUT_INVALID
                - HYGIENE_FIELD_UNMAPPED
                - HYGIENE_SCOPE_FORBIDDEN
                - HYGIENE_EMPTY_SCOPE
                - HYGIENE_SOURCE_UNAVAILABLE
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
            - scopeVerified
            - coverage
            - findings
            - duplicateClusters
            - recordVerdicts
            - fixProposals
            - mergeProposals
            - summary
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
---

# CRM 卫生检查（S034）

> Work Skill · v2 实体编号 S034 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S034-crm-hygiene.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

只读扫描 CRM 记录质量问题（完整性/时效性/一致性/唯一性/有效性 + 线索去重与同意记录），区分 blank 与 not queried；修复交给 S029，本身零写副作用。

## 审计范围与汇总核对

先按授权范围确定待审计记录，并为所有记录保留原始 `sourceRecordRef`。逐条执行适用的规则。对仍开放的商机，金额已读但为空时记 `R-AMT-BLANK`；有效关闭日期早于 `asOf` 时记 `R-CLOSE-PAST`。未读取的字段不当作空值，根据契约登记跳过原因。每条发现指向实际被审计的记录。

在获授权的只读计算环境中，用 `node scripts/summarize-audit.mjs < audit.json` 汇总。输入 `records` 只需每条已审计记录的 `sourceRecordRef` 与 `ownerId`，`findings` 只需发现的 `sourceRecordRef`、`rule` 和 `severity`。把计算得到的 `recordsAudited` 放入 `coverage`，并采用返回的 `recordVerdicts` 和 `summary`。按记录统计严重、待关注和可用数量；`byRule` 按发现计数，`byOwner` 按有发现的不同记录计数。

修复提议的原值必须来自该记录的已读字段。没有可核实的新值时使用 `needs-owner-input`。本 Skill 仅做只读审计和提议。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S034-crm-hygiene.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S034-crm-hygiene.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：crm.read、docs.read、email.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/crm-hygiene-check/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/update-opportunity/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W011 Lead-to-Qualified（矩阵第 17 行）末位（`lead-gate` 模式）；W015 Weekly Pipeline Review（第 21 行）。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S034 的行；本文件不复述矩阵。
