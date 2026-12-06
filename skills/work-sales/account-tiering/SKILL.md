---
name: account-tiering
description: 按已定义的理想客户画像和有来源的互动信号计算账户分层。
version: 1.0.5
capability_id: WX-WORK-S022
metadata:
  work:
    stableId: S022
    domain: "Sales"
    riskClass: low
    dependencies:
      required:
        - sandbox.exec
      optional:
        - "crm.read"
        - "email.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/account-tiering/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "refoundai/lenny-skills"
        path: "skills/defining-icp/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S022
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - book-tiering
            - account-check
        asOf:
          type: string
        scope:
          type: object
          properties:
            kind:
              enum:
                - self
                - named-list
                - saved-view
                - team
                - account-refs
            accountRefs:
              type: array
              items:
                type: string
            savedViewRef:
              type: string
            teamId:
              type: string
          required:
            - kind
          additionalProperties: false
        leadCompanyKeys:
          type: array
          items:
            type: object
            properties:
              leadRef:
                type: string
              companyName:
                type: string
              emailDomain:
                type: string
              uscc:
                type: string
                pattern: ^[0-9ABCDEFGHJKLMNPQRTUWXY]{18}$
              firmographics:
                type: object
                properties:
                  fields:
                    type: object
                    additionalProperties:
                      type:
                        - string
                        - number
                        - 'null'
                  s021FactIds:
                    type: object
                    additionalProperties:
                      type: array
                      items:
                        type: string
                      minItems: 1
                required:
                  - fields
                  - s021FactIds
                additionalProperties: false
            required:
              - leadRef
            additionalProperties: false
        accounts:
          type: array
          items:
            type: object
            properties:
              sourceAccountRef:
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
              contacts:
                type: array
                items:
                  type: object
                  properties:
                    contactRef:
                      type: string
                    title:
                      type:
                        - string
                        - 'null'
                    engagedWithin90d:
                      type: boolean
                  required:
                    - contactRef
                  additionalProperties: false
              openOpportunities:
                type: array
                items:
                  type: object
                  properties:
                    opportunityRef:
                      type: string
                    stage:
                      type: string
                    amount:
                      type:
                        - number
                        - 'null'
                    closeDate:
                      type:
                        - string
                        - 'null'
                  required:
                    - opportunityRef
                    - stage
                  additionalProperties: false
              lastActivityAt:
                type:
                  - string
                  - 'null'
              inboundThreadRefs90d:
                type: array
                items:
                  type: string
            required:
              - sourceAccountRef
              - ownerId
              - fields
            additionalProperties: false
        icpDefinition:
          type: object
          properties:
            icpVersion:
              type: string
            industries:
              type: array
              items:
                type: string
            adjacentIndustries:
              type: array
              items:
                type: string
            sizeBasis:
              enum:
                - employees
                - annualRevenue
            sizeRange:
              type: object
              properties:
                min:
                  type: number
                max:
                  type: number
                currency:
                  enum:
                    - CNY
                    - USD
              required:
                - min
                - max
              additionalProperties: false
            targetTitles:
              type: array
              items:
                type: string
            nearTitles:
              type: array
              items:
                type: string
            hardDisqualifiers:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  field:
                    type: string
                  op:
                    enum:
                      - eq
                      - in
                  value:
                    anyOf:
                      - type: string
                      - type: array
                        items:
                          type: string
                required:
                  - id
                  - field
                  - op
                  - value
                additionalProperties: false
            softDisqualifiers:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  field:
                    type: string
                  op:
                    enum:
                      - eq
                      - in
                  value:
                    anyOf:
                      - type: string
                      - type: array
                        items:
                          type: string
                required:
                  - id
                  - field
                  - op
                  - value
                additionalProperties: false
          additionalProperties: false
        weights:
          type: object
          properties:
            fit:
              type: object
              additionalProperties:
                type: number
                minimum: 0
            engagement:
              type: object
              additionalProperties:
                type: number
                minimum: 0
          additionalProperties: false
        signalOverrides:
          type: array
          items:
            type: object
            properties:
              axis:
                enum:
                  - fit
                  - engagement
              signalId:
                type: string
              field:
                type: string
              weight:
                type: number
              scoring:
                type: array
                items:
                  type: object
                  properties:
                    when:
                      type: string
                    points:
                      type: number
                  required:
                    - when
                    - points
                  additionalProperties: false
            required:
              - axis
              - signalId
              - field
              - weight
              - scoring
            additionalProperties: false
        cutoff:
          type: number
          exclusiveMinimum: 0
          exclusiveMaximum: 10
        minAxisCoverage:
          type: number
          exclusiveMinimum: 0
          maximum: 10
        fitCapOnHardDq:
          type: number
        hysteresisBand:
          type: number
          minimum: 0
          maximum: 2
        previousTiering:
          type: object
          properties:
            icpVersion:
              type: string
            weights:
              type: object
              properties:
                fit:
                  type: object
                  additionalProperties:
                    type: number
                engagement:
                  type: object
                  additionalProperties:
                    type: number
              required:
                - fit
                - engagement
              additionalProperties: false
            tiers:
              type: array
              items:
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
                required:
                  - sourceAccountRef
                  - tier
                additionalProperties: false
          required:
            - icpVersion
            - weights
            - tiers
          additionalProperties: false
        jurisdiction:
          enum:
            - CN
            - US
            - mixed
      required:
        - mode
        - asOf
        - scope
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        error:
          type: object
          properties:
            code:
              enum:
                - TIERING_INPUT_INVALID
                - TIERING_ICP_UNDEFINED
                - TIERING_FIELD_UNMAPPED
                - TIERING_SCOPE_FORBIDDEN
                - TIERING_EMPTY_SCOPE
                - TIERING_SOURCE_UNAVAILABLE
            detail:
              type: string
            missingFields:
              type: array
              items:
                type: string
          required:
            - code
            - detail
          if:
            properties:
              code:
                const: TIERING_ICP_UNDEFINED
            required:
              - code
          then:
            required:
              - missingFields
            properties:
              missingFields:
                minItems: 1
                uniqueItems: true
                items:
                  enum:
                    - icpVersion
                    - industry
                    - size
                    - targetRole
          additionalProperties: false
        mode:
          enum:
            - book-tiering
            - account-check
        asOf:
          type: string
        asOfSource:
          enum:
            - input
            - upload-max-date
        icpVersion:
          type: string
        parameters:
          type: object
          properties:
            cutoff:
              type: number
            minAxisCoverage:
              type: number
            fitCapOnHardDq:
              type: number
            hysteresisBand:
              type: number
            weights:
              type: object
              properties:
                fit:
                  type: object
                  additionalProperties:
                    type: number
                engagement:
                  type: object
                  additionalProperties:
                    type: number
              required:
                - fit
                - engagement
              additionalProperties: false
          required:
            - cutoff
            - minAxisCoverage
            - fitCapOnHardDq
            - hysteresisBand
            - weights
          additionalProperties: false
        scopeVerified:
          type: object
          properties:
            kind:
              enum:
                - self
                - named-list
                - saved-view
                - team
                - account-refs
                - caller-supplied
            narrowedFrom:
              type: string
          required:
            - kind
          additionalProperties: false
        accounts:
          type: array
          items:
            type: object
            properties:
              sourceAccountRef:
                type: string
              ownerId:
                type:
                  - string
                  - 'null'
              fitEvidence:
                type: object
                additionalProperties:
                  type: array
                  items:
                    type: string
              accountMatch:
                type: object
                properties:
                  leadRef:
                    type: string
                  status:
                    enum:
                      - unique
                      - ambiguous
                      - none
                  candidates:
                    type: array
                    items:
                      type: string
                  matchedOn:
                    enum:
                      - uscc
                      - emailDomain
                      - normalizedName
                required:
                  - leadRef
                  - status
                additionalProperties: false
              fit:
                type: object
                properties:
                  score:
                    type:
                      - number
                      - 'null'
                  usedWeight:
                    type: number
                  rows:
                    type: array
                    items:
                      type: object
                      properties:
                        signalId:
                          type: string
                        weight:
                          type: number
                        state:
                          enum:
                            - value
                            - blank
                            - not-queried
                        observed:
                          type:
                            - string
                            - number
                            - 'null'
                        points:
                          type: number
                        normalizedPoints:
                          type: number
                      required:
                        - signalId
                        - weight
                        - state
                        - observed
                        - points
                        - normalizedPoints
                      additionalProperties: false
                required:
                  - score
                  - usedWeight
                  - rows
                additionalProperties: false
              engagement:
                type: object
                properties:
                  score:
                    type:
                      - number
                      - 'null'
                  usedWeight:
                    type: number
                  rows:
                    type: array
                    items:
                      type: object
                      properties:
                        signalId:
                          type: string
                        weight:
                          type: number
                        state:
                          enum:
                            - value
                            - blank
                            - not-queried
                        observed:
                          type:
                            - string
                            - number
                            - 'null'
                        points:
                          type: number
                        normalizedPoints:
                          type: number
                      required:
                        - signalId
                        - weight
                        - state
                        - observed
                        - points
                        - normalizedPoints
                      additionalProperties: false
                required:
                  - score
                  - usedWeight
                  - rows
                additionalProperties: false
              tier:
                enum:
                  - A
                  - B
                  - C
                  - deprioritize
                  - unscorable
                  - fit-only
              hardDqIds:
                type: array
                items:
                  type: string
              softDqIds:
                type: array
                items:
                  type: string
              motion:
                enum:
                  - advance-open-opp-multithread
                  - outbound-sequence-find-trigger
                  - single-discovery-call-confirm-fit
                  - quarterly-revisit
                  - none
              nextAction:
                type: object
                properties:
                  text:
                    type: string
                  citesFields:
                    type: array
                    items:
                      type: string
                required:
                  - text
                  - citesFields
                additionalProperties: false
              change:
                type: object
                properties:
                  previousTier:
                    type: string
                  heldByHysteresis:
                    type: boolean
                required:
                  - previousTier
                  - heldByHysteresis
                additionalProperties: false
            required:
              - sourceAccountRef
              - ownerId
              - fit
              - engagement
              - tier
              - hardDqIds
              - softDqIds
              - motion
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    hardDqIds:
                      minItems: 1
                then:
                  properties:
                    tier:
                      not:
                        enum:
                          - A
                          - B
              - if:
                  properties:
                    tier:
                      enum:
                        - unscorable
                        - fit-only
                then:
                  properties:
                    motion:
                      const: none
              - if:
                  properties:
                    tier:
                      const: fit-only
                then:
                  required:
                    - accountMatch
                  properties:
                    sourceAccountRef:
                      pattern: ^lead:.+
                    ownerId:
                      type: 'null'
                    accountMatch:
                      properties:
                        status:
                          const: none
                    fit:
                      properties:
                        score:
                          type: number
                    engagement:
                      properties:
                        score:
                          type: 'null'
        coverageGaps:
          type: array
          items:
            type: object
            properties:
              sourceAccountRef:
                type: string
              kind:
                enum:
                  - stale-high-tier
                  - unscorable
                  - ambiguous-match
                  - no-account-record
              detail:
                type: string
              missingFields:
                type: array
                items:
                  type: string
              handoff:
                const: S034
            required:
              - sourceAccountRef
              - kind
              - detail
            additionalProperties: false
        summary:
          type: object
          properties:
            A:
              type: number
            B:
              type: number
            C:
              type: number
            deprioritize:
              type: number
            unscorable:
              type: number
            fitOnly:
              type: number
            movedUp:
              type: number
            movedDown:
              type: number
            held:
              type: number
          required:
            - A
            - B
            - C
            - deprioritize
            - unscorable
            - fitOnly
            - movedUp
            - movedDown
            - held
          additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              sourceRef:
                type: string
              field:
                type: string
              excerpt:
                type: string
            required:
              - sourceRef
              - field
              - excerpt
            additionalProperties: false
        warnings:
          type: array
          items:
            type: object
            properties:
              code:
                const: TIERING_PREVIOUS_INCOMPATIBLE
              detail:
                type: string
              previousIcpVersion:
                type: string
            required:
              - code
              - detail
            additionalProperties: false
      oneOf:
        - required:
            - mode
            - asOf
            - asOfSource
            - icpVersion
            - parameters
            - scopeVerified
            - accounts
            - coverageGaps
            - summary
            - injectionFlags
            - warnings
          not:
            required:
              - error
        - required:
            - error
          maxProperties: 1
      additionalProperties: false
      if:
        properties:
          mode:
            const: book-tiering
      then:
        properties:
          accounts:
            items:
              properties:
                tier:
                  not:
                    const: fit-only
---

# 账户分层（S022）

> Work Skill · v2 实体编号 S022 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S022-account-tiering.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

把候选/既有账户按 Fit（契合度）× Engagement（参与度）两轴打分归入四象限，缺信号的维度去掉并重新归一且注明，输出可解释到具体信号、可复现的分层结果与建议打法。

## 评分与分层顺序

分层前检查 ICP 版本、行业集合、规模与目标角色。若配置不存在或不完整，返回 `TIERING_ICP_UNDEFINED`，将缺项按 `icpVersion`、`industry`、`size`、`targetRole` 的顺序填入 `error.missingFields`。规模要求同时有 `sizeBasis` 与 `sizeRange`。此时停止处理并省略 `accounts`，不要从现有账户推测配置。

配置齐全时，用已授权的沙盒执行 `node /skills/account-tiering/scripts/score-accounts.mjs`。将原始请求和本次已获准读取的账户快照合并为一个 JSON 对象，经标准输入传入。工具只计算请求和提供的快照，缺失信号保留原状。输出中的权重、信号、分数、缺口和层级使用脚本结果。如果脚本未获授权或运行失败，停止评分并报告原因。

先确定生效参数并原样回显。使用输入给出的参数；缺省 `cutoff=6`、`minAxisCoverage=6`、`fitCapOnHardDq=2`、`hysteresisBand=0.5`。两轴分别使用契约的权重，各轴权重和为 10。

每个信号输出一行。`observed` 只接受字符串、数字或 null。开放商机、入站线程和已互动联系人用符合条件的数量表示，不能写布尔值、数组或对象。实际读取且为空的字段记 `blank`，计 0 分并保留权重。明确读到的零计数是 `value`。未提供或无权读取的信号记 `not-queried`，`observed=null`，不计分也不计入 `usedWeight`。

各轴先合计该轴已读权重。低于覆盖率下限时轴分数为 null。覆盖达标时将各行得分乘以 `10 / usedWeight`，保持各行归一分数与轴总分一致。命中硬性不合格条件时，按 Fit 封顶同比压低得分行。再用实际 `cutoff` 判高低，等于阈值计高。双高为 A（`advance-open-opp-multithread`），Fit 高而 Engagement 低为 B，Fit 低而 Engagement 高为 C，双低为 `deprioritize`。`account-check` 的无匹配分支按契约输出 `fit-only` 或 `unscorable`。滞回只用于兼容的历史分层，硬性不合格导致的降级直接生效。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S022-account-tiering.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S022-account-tiering.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：sandbox.exec
- optional：crm.read、email.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/account-tiering/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `refoundai/lenny-skills`（`skills/defining-icp/SKILL.md`，commit `13598cc54e09…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

W011 Lead-to-Qualified（矩阵第 17 行）S024 之后做分层；D005 Sales Representative 白名单内 Skill，可即席对单账户重算层级（`account-check` 模式）。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S022 的行；本文件不复述矩阵。
