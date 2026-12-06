---
name: product-launch
description: 根据已核验的产品变更计算发布等级、检查就绪门并规划发布后读数。
version: 1.0.4
capability_id: WX-WORK-S073
metadata:
  work:
    stableId: S073
    domain: "Product"
    riskClass: low
    dependencies:
      required:
        - sandbox.exec
      optional:
        - knowledge.read
    provenance:
      - repo: "RefoundAI/lenny-skills"
        path: "skills/launch-planning/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/gtm-0-to-1-launch/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "marketing/skills/campaign-plan/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S073
    inputSchema:
      type: object
      properties:
        mode:
          enum: [plan, readout]
        readoutRef:
          type: string
        launchName:
          type: string
          minLength: 1
          maxLength: 80
        changeRefs:
          type: array
          items:
            type: object
            properties:
              refId:
                type: string
              kind:
                enum:
                  - prd
                  - issue
                  - pr
                  - release-note
                  - design
              version:
                type: string
            required:
              - refId
              - kind
              - version
            additionalProperties: false
          minItems: 1
        targetDate:
          type: string
          pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
        audience:
          type: object
          properties:
            segments:
              type: array
              items:
                type: string
            estUserSharePct:
              type: number
              minimum: 0
              maximum: 100
          required:
            - segments
            - estUserSharePct
          additionalProperties: false
        pricingChange:
          type: boolean
        breaking:
          type: boolean
        regulatedData:
          type: array
          items:
            enum:
              - personal-info
              - minor
              - health
              - payment
              - none
        jurisdictions:
          type: array
          items:
            enum:
              - CN
              - US
              - other
          minItems: 1
        evidence:
          type: array
          items:
            type: object
            properties:
              evidenceId:
                type: string
              gateId:
                $ref: '#/definitions/gateId'
              ref:
                type: string
              capturedAt:
                type: string
            required:
              - evidenceId
              - gateId
              - ref
              - capturedAt
            additionalProperties: false
        positioningRef:
          type: string
        locale:
          enum:
            - zh-CN
            - en-US
      required:
        - launchName
        - changeRefs
        - targetDate
        - audience
        - pricingChange
        - breaking
        - regulatedData
        - jurisdictions
        - evidence
        - locale
      additionalProperties: false
      definitions:
        gateId:
          enum:
            - G-STAKEHOLDER
            - G-POSITIONING
            - G-DOCS
            - G-SUPPORT
            - G-ROLLBACK
            - G-METRICS
            - G-PRICING-LEGAL
            - G-CN-ICP
            - G-CN-ALGO-FILING
            - G-CN-PIPL
            - G-US-CLAIMS
            - G-US-ACCESSIBILITY
            - G-US-PRIVACY
    outputSchema:
      definitions:
        gateId:
          enum:
            - G-STAKEHOLDER
            - G-POSITIONING
            - G-DOCS
            - G-SUPPORT
            - G-ROLLBACK
            - G-METRICS
            - G-PRICING-LEGAL
            - G-CN-ICP
            - G-CN-ALGO-FILING
            - G-CN-PIPL
            - G-US-CLAIMS
            - G-US-ACCESSIBILITY
            - G-US-PRIVACY
      anyOf:
        - type: object
          properties:
            packetId:
              type: string
            launchName:
              type: string
            targetDate:
              type: string
              format: date
            inputDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            tier:
              enum:
                - 1
                - 2
                - 3
                - 4
            tierTrace:
              type: object
              properties:
                reach:
                  enum:
                    - 0
                    - 1
                    - 2
                    - 3
                monetization:
                  enum:
                    - 0
                    - 1
                    - 2
                    - 3
                migration:
                  enum:
                    - 0
                    - 1
                    - 2
                    - 3
                regulatory:
                  enum:
                    - 0
                    - 1
                    - 2
                    - 3
                total:
                  type: number
              required:
                - reach
                - monetization
                - migration
                - regulatory
                - total
              additionalProperties: false
            changes:
              type: array
              items:
                type: object
                properties:
                  changeId:
                    type: string
                  refId:
                    type: string
                  userFacing:
                    type: boolean
                  breaking:
                    type: boolean
                  inScope:
                    type: boolean
                required:
                  - changeId
                  - refId
                  - userFacing
                  - breaking
                  - inScope
                additionalProperties: false
            gates:
              type: array
              items:
                type: object
                properties:
                  gateId:
                    $ref: '#/definitions/gateId'
                  required:
                    type: boolean
                  status:
                    enum:
                      - pass
                      - blocked
                      - n/a
                  evidenceIds:
                    type: array
                    items:
                      type: string
                  missing:
                    type: string
                  blocksChangeIds:
                    type: array
                    items:
                      type: string
                required:
                  - gateId
                  - required
                  - status
                  - evidenceIds
                additionalProperties: false
            readiness:
              enum:
                - go
                - go-with-cut
                - decision-required
                - no-go
            dateOptions:
              type: array
              items:
                type: object
                properties:
                  option:
                    enum:
                      - cut-scope
                      - downgrade-tier
                      - slip-date
                  rank:
                    type: number
                  cost:
                    type: string
                  newDate:
                    type: string
                    pattern: ^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$
                required:
                  - option
                  - rank
                  - cost
                additionalProperties: false
            rollout:
              type: array
              items:
                type: object
                properties:
                  stage:
                    enum:
                      - internal
                      - allowlist
                      - percent
                      - ga
                  percent:
                    type: number
                    minimum: 0
                    maximum: 100
                  entryCriteria:
                    type: array
                    items:
                      type: string
                  observeHours:
                    type: number
                  guardrails:
                    type: array
                    items:
                      type: object
                      properties:
                        metric:
                          type: string
                        threshold:
                          type: string
                      required:
                        - metric
                        - threshold
                      additionalProperties: false
                  rollbackTrigger:
                    type: string
                required:
                  - stage
                  - entryCriteria
                  - observeHours
                  - guardrails
                  - rollbackTrigger
                additionalProperties: false
            commsMatrix:
              type: array
              items:
                type: object
                properties:
                  audience:
                    enum:
                      - internal
                      - sales
                      - support
                      - existing-users
                      - prospects
                      - partners
                      - regulator
                  offsetDays:
                    type: number
                  mustKnow:
                    type: array
                    items:
                      type: string
                      maxLength: 120
                  handoffSkill:
                    enum:
                      - S037
                      - S041
                      - S042
                      - S054
                      - human
                required:
                  - audience
                  - offsetDays
                  - mustKnow
                  - handoffSkill
                additionalProperties: false
            readouts:
              type: array
              items:
                type: object
                properties:
                  day:
                    enum:
                      - 1
                      - 7
                      - 30
                  metric:
                    type: string
                  definition:
                    type: string
                  baselineRef:
                    type:
                      - string
                      - 'null'
                  failThreshold:
                    type: string
                required:
                  - day
                  - metric
                  - definition
                  - baselineRef
                  - failThreshold
                additionalProperties: false
            readoutVerdict:
              enum: [pass, fail, insufficient-evidence]
            stallLayer:
              enum:
                - positioning
                - experience
                - alignment
            humanDecisionRequired:
              type: boolean
          required:
            - packetId
            - launchName
            - inputDigest
            - targetDate
            - tier
            - tierTrace
            - changes
            - gates
            - readiness
            - rollout
            - commsMatrix
            - readouts
            - humanDecisionRequired
          additionalProperties: false
          allOf:
            - if:
                properties:
                  readiness:
                    const: decision-required
              then:
                required:
                  - dateOptions
                properties:
                  humanDecisionRequired:
                    const: true
              else:
                not:
                  required:
                    - dateOptions
                properties:
                  humanDecisionRequired:
                    const: false
            - if:
                properties:
                  readiness:
                    const: go
              then:
                properties:
                  gates:
                    not:
                      contains:
                        allOf:
                          - required:
                              - required
                            properties:
                              required:
                                const: true
                          - properties:
                              status:
                                not:
                                  const: pass
              else:
                properties:
                  gates:
                    contains:
                      allOf:
                        - required:
                            - required
                          properties:
                            required:
                              const: true
                        - properties:
                            status:
                              not:
                                const: pass
            - if:
                properties:
                  tier:
                    enum:
                      - 1
                      - 2
              then:
                properties:
                  rollout:
                    minItems: 2
                    items:
                      properties:
                        rollbackTrigger:
                          minLength: 1
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [E_NO_USER_FACING_CHANGE, E_TARGET_DATE_PAST, E_CHANGE_REF_UNREADABLE, E_EVIDENCE_GATE_MISMATCH, E_JURISDICTION_UNSUPPORTED, E_READOUT_UNREADABLE, E_INPUT_INVALID]
                refId:
                  type: string
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 产品发布（S073）

> Work Skill · v2 实体编号 S073 · 领域 Product
> 依据 `requirements/work-stack-v2/skills/S073-product-launch.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

就绪门核对利益相关方签字、外部日期作为 forcing function；发布成功只认激活/留存读数，不认曝光；不含内容日历/渠道矩阵（归 S041）。

先按 `changeRefs` 逐条读取对应的变更证据，确认是否真正改变用户体验、界面、功能或公开 API。纯内部重构不算面向用户的变更。所有已核验变更都只影响内部实现时，返回 `{"error":{"code":"E_NO_USER_FACING_CHANGE"}}` 并停止生成发布包。

## 确定性分级

核验到面向用户的变更后，用获授权的沙盒运行 `node /skills/product-launch/scripts/score-tier.mjs`。从标准输入传入单个 JSON 对象。若输入已写入沙盒临时文件，可通过 `<` 重定向该文件。将 `audience.estUserSharePct` 映射到 `share`，保留输入的 `pricingChange`、`breaking`，将合并核验后的受监管类型写入 `regulated`，并将已经读取且面向用户的变更条目写入 `changes`。计费路径标记只依据已读取、已核验的 PR 路径。使用脚本输出的 `tier` 和 `tierTrace`，据此选择就绪门。脚本失败或权限缺失时停止分级并报告原因。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S073-product-launch.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S073-product-launch.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：sandbox.exec
- optional：knowledge.read
- 完整依赖与授权边界见实体文档对应章节。
