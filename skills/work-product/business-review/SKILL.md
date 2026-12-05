---
name: business-review
version: 1.0.3
capability_id: WX-WORK-S155
metadata:
  work:
    stableId: S155
    domain: "Operations & Project"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional:
        - project.read
        - metric.read
        - finance.ledger.read
        - principal.visibility.check
        - org.config.read
        - citation.record
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "finance/skills/variance-analysis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/gtm-board-and-investor-communication/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S155
    inputSchema:
      type: object
      properties:
        reviewKind:
          enum:
            - executive-weekly
            - roadmap-outcome
            - financial-period
            - pmo-portfolio
            - ops-adhoc
        period:
          type: object
          properties:
            start:
              type: string
              pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
            end:
              type: string
              pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
            timezone:
              type: string
          required:
            - start
            - end
            - timezone
          additionalProperties: false
        calendar:
          enum:
            - CN-mainland
            - US-federal
            - custom
        locale:
          enum:
            - zh-CN
            - en-US
        comparisonBases:
          type: array
          items:
            enum:
              - target
              - budget
              - forecast
              - prior-period
              - prior-year
          minItems: 1
        commitments:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
              kind:
                enum:
                  - metric-target
                  - milestone
                  - budget-line
                  - roadmap-outcome
              metricRef:
                type: string
              definitionVersion:
                type: string
              polarity:
                enum:
                  - higher-is-better
                  - lower-is-better
                  - band
              targetValue:
                type: number
              band:
                type: object
                properties:
                  low:
                    type: number
                  high:
                    type: number
                required:
                  - low
                  - high
                additionalProperties: false
              targetSetAt:
                type: string
              targetRevisions:
                type: array
                items:
                  type: object
                  properties:
                    value:
                      type: number
                    revisedAt:
                      type: string
                    revisedBy:
                      type: string
                    evidenceRefId:
                      type: string
                  required:
                    - value
                    - revisedAt
                    - revisedBy
                    - evidenceRefId
                  additionalProperties: false
              ownerPrincipalId:
                type: string
            required:
              - commitmentId
              - kind
              - polarity
              - targetSetAt
            additionalProperties: false
          minItems: 1
        actuals:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
              basis:
                type: string
              value:
                type:
                  - number
                  - 'null'
              definitionVersion:
                type: string
              window:
                type: object
                properties:
                  start:
                    type: string
                    pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
                  end:
                    type: string
                    pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
                required:
                  - start
                  - end
                additionalProperties: false
              producedBy:
                type: string
              evidenceRefId:
                type: string
            required:
              - commitmentId
              - basis
              - value
              - definitionVersion
              - window
              - producedBy
              - evidenceRefId
            additionalProperties: false
        materiality:
          type: object
          properties:
            target:
              type: object
              properties:
                absThreshold:
                  type: number
                pctThreshold:
                  type: number
              required:
                - absThreshold
                - pctThreshold
              additionalProperties: false
            budget:
              type: object
              properties:
                absThreshold:
                  type: number
                pctThreshold:
                  type: number
              required:
                - absThreshold
                - pctThreshold
              additionalProperties: false
            forecast:
              type: object
              properties:
                absThreshold:
                  type: number
                pctThreshold:
                  type: number
              required:
                - absThreshold
                - pctThreshold
              additionalProperties: false
            prior-period:
              type: object
              properties:
                absThreshold:
                  type: number
                pctThreshold:
                  type: number
              required:
                - absThreshold
                - pctThreshold
              additionalProperties: false
            prior-year:
              type: object
              properties:
                absThreshold:
                  type: number
                pctThreshold:
                  type: number
              required:
                - absThreshold
                - pctThreshold
              additionalProperties: false
          additionalProperties: false
        persistenceWindow:
          type: number
        priorReviewRef:
          type: object
          properties:
            artifactId:
              type: string
            versionId:
              type: string
          required:
            - artifactId
            - versionId
          additionalProperties: false
        driverAnalyses:
          type: array
          items:
            type: object
            properties:
              ref:
                type: string
              producedBySkill:
                enum:
                  - S085
                  - S072
                  - S010
                  - S144
                  - S145
                  - S079
                  - S009
                  - S008
                  - other
              coversCommitmentIds:
                type: array
                items:
                  type: string
              evidenceRefId:
                type: string
            required:
              - ref
              - producedBySkill
              - coversCommitmentIds
              - evidenceRefId
            additionalProperties: false
        governance:
          type: object
          properties:
            decisionRights:
              type: array
              items:
                type: object
                properties:
                  role:
                    type: string
                  scope:
                    type: string
                required:
                  - role
                  - scope
                additionalProperties: false
          required:
            - decisionRights
          additionalProperties: false
        audience:
          type: object
          properties:
            kind:
              enum:
                - author-only
                - internal-leadership
                - board
            recipientPrincipalIds:
              type: array
              items:
                type: string
          required:
            - kind
          additionalProperties: false
        userProvidedFacts:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              about:
                type: string
            required:
              - text
              - about
            additionalProperties: false
      required:
        - reviewKind
        - period
        - calendar
        - locale
        - comparisonBases
        - commitments
        - actuals
        - audience
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        reviewId:
          type: string
        reviewKind:
          enum:
            - executive-weekly
            - roadmap-outcome
            - financial-period
            - pmo-portfolio
            - ops-adhoc
        period:
          type: object
          properties:
            start:
              type: string
              pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
            end:
              type: string
              pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
            timezone:
              type: string
          required:
            - start
            - end
            - timezone
          additionalProperties: false
        scorecard:
          type: array
          items:
            type: object
            properties:
              commitmentId:
                type: string
              comparable:
                type: boolean
              incomparableReason:
                enum:
                  - definition-mismatch
                  - window-mismatch
                  - no-actual
                  - dependency-unavailable
              perBasis:
                type: array
                items:
                  type: object
                  properties:
                    basis:
                      type: string
                    baseValue:
                      type:
                        - number
                        - 'null'
                    actual:
                      type:
                        - number
                        - 'null'
                    absDelta:
                      type:
                        - number
                        - 'null'
                    pctDelta:
                      type:
                        - number
                        - 'null'
                    direction:
                      enum:
                        - favorable
                        - unfavorable
                        - within-band
                        - n/a
                    significance:
                      enum:
                        - significant
                        - not-significant
                        - threshold-not-configured
                        - n/a
                    flags:
                      type: array
                      items:
                        enum:
                          - new-deviation
                          - persistent
                          - direction-flip
                          - target-revised-in-period
                  required:
                    - basis
                    - baseValue
                    - actual
                    - absDelta
                    - pctDelta
                    - direction
                    - significance
                    - flags
                  additionalProperties: false
              evidenceRefIds:
                type: array
                items:
                  type: string
            required:
              - commitmentId
              - comparable
              - perBasis
              - evidenceRefIds
            additionalProperties: false
            if:
              properties:
                comparable:
                  const: false
            then:
              properties:
                perBasis:
                  items:
                    properties:
                      absDelta:
                        type: 'null'
                      pctDelta:
                        type: 'null'
                      significance:
                        const: n/a
        priorActions:
          type: array
          items:
            type: object
            properties:
              actionId:
                type: string
              completion:
                enum:
                  - done
                  - partially-done
                  - not-done
                  - unknown
              effect:
                enum:
                  - moved-target-metric
                  - no-measurable-effect
                  - too-early
                  - not-assessable
              causalClaim:
                enum:
                  - correlation-only
                  - none
              evidenceRefIds:
                type: array
                items:
                  type: string
            required:
              - actionId
              - completion
              - effect
              - causalClaim
              - evidenceRefIds
            additionalProperties: false
        findings:
          type: array
          items:
            type: object
            properties:
              findingId:
                type: string
              rank:
                type: number
              commitmentIds:
                type: array
                items:
                  type: string
              explanation:
                type: object
                properties:
                  status:
                    enum:
                      - explained
                      - partially-explained
                      - unexplained
                  driverAnalysisRefs:
                    type: array
                    items:
                      type: string
                required:
                  - status
                  - driverAnalysisRefs
                additionalProperties: false
                if:
                  properties:
                    status:
                      const: explained
                then:
                  properties:
                    driverAnalysisRefs:
                      minItems: 1
              statement:
                type: string
              seasonalityCaveat:
                type: string
              evidenceRefIds:
                type: array
                items:
                  type: string
            required:
              - findingId
              - rank
              - commitmentIds
              - explanation
              - statement
              - evidenceRefIds
            additionalProperties: false
        decisionsNeeded:
          type: array
          items:
            type: object
            properties:
              decisionId:
                type: string
              question:
                type: string
              ownerRole:
                anyOf:
                  - type: string
                  - const: owner-unassigned
              options:
                type: array
                items:
                  type: object
                  properties:
                    optionId:
                      type: string
                    label:
                      type: string
                    expectedImpact:
                      type: string
                    evidenceRefIds:
                      type: array
                      items:
                        type: string
                  required:
                    - optionId
                    - label
                    - expectedImpact
                    - evidenceRefIds
                  additionalProperties: false
                minItems: 2
              recommendedOptionId:
                type: 'null'
              linkedFindingIds:
                type: array
                items:
                  type: string
            required:
              - decisionId
              - question
              - ownerRole
              - options
              - recommendedOptionId
              - linkedFindingIds
            additionalProperties: false
        coverageGaps:
          type: array
          items:
            type: object
            properties:
              kind:
                enum:
                  - missing-actual
                  - dependency-failed
                  - redacted
                  - no-prior-review
              ref:
                type: string
              count:
                type: number
            required:
              - kind
            additionalProperties: false
        clearance:
          enum:
            - author-only
            - cleared
        clearanceBasis:
          type: string
        redactions:
          type: array
          items:
            type: object
            properties:
              reason:
                enum:
                  - recipient-not-cleared
                  - possible-mnpi
                  - personal-data
              count:
                type: number
            required:
              - reason
              - count
            additionalProperties: false
        renderedDraft:
          type: object
          properties:
            locale:
              type: string
            body:
              type: string
          required:
            - locale
            - body
          additionalProperties: false
        deliveryState:
          const: draft-not-sent
      required:
        - reviewId
        - reviewKind
        - period
        - scorecard
        - priorActions
        - findings
        - decisionsNeeded
        - coverageGaps
        - clearance
        - clearanceBasis
        - redactions
        - renderedDraft
        - deliveryState
      additionalProperties: false
---

# 业务复盘（S155）

> Work Skill · v2 实体编号 S155 · 领域 Operations & Project
> 依据 `requirements/work-stack-v2/skills/S155-business-review.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

金额+百分比双阈值任一越过即触发显著性，坏消息前置，上期复盘行动是否闭环要有账本，解释必须引用上游分析产物。

## 用已核实的对照值解释偏差

1. 先核对实际值的定义版本、窗口和证据，再与请求的基准对比。`absDelta = actual − baseValue`，保留负号。`pctDelta = 100 × absDelta / |baseValue|`，所以 5% 输出 5，基准为零时输出 null。方向另按指标的高低偏好判断。
2. 用差值的绝对大小判断显著性：原单位差额或百分比变化任一严格超过对应阈值即为 `significant`。差值字段仍保留符号。
3. 用稳定 ID（`F1`、`F2` 等）标记排序后的发现。没有已核实且覆盖该指标的驱动分析时，`explanation.status = "unexplained"`，驱动分析引用留空，正文只陈述已核实的偏差。显著且不利的偏差形成待决项，引用对应发现 ID，并填与该指标或复盘范围匹配的授权决策角色。缺少授权角色时用 `owner-unassigned`。待决项至少给两个备选项，含 `optionId = "maintain-current"` 的「维持现状」方案，`recommendedOptionId = null`。

4. 发现按严重程度排序，不利偏差优先，`rank` 从 1 连续编号。复盘的 `clearance` 为 `author-only`，`deliveryState` 为 `draft-not-sent`。存在覆盖缺口时，在草稿里说明缺口。只有证据支持时才填写字符串 `seasonalityCaveat`，否则省略该属性。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S155-business-review.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S155-business-review.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read
- optional：project.read, metric.read, finance.ledger.read, principal.visibility.check, org.config.read, citation.record
- 完整依赖与授权边界见实体文档对应章节。
