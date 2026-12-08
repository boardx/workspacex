---
name: customer-intelligence
version: 1.0.3
capability_id: WX-WORK-S021
metadata:
  work:
    stableId: S021
    domain: "Sales"
    riskClass: low
    dependencies:
      required:
        - "web.search"
        - "web.fetch"
        - "knowledge.search"
        - "knowledge.read"
      optional:
        - "crm.read"
        - "enrichment.company.read"
        - "registry.cn.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/account-research/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/account-context/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S021
    inputSchema:
      type: object
      properties:
        subject:
          type: object
          properties:
            name:
              type: string
              minLength: 1
            domain:
              type: string
              pattern: ^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$
            registryId:
              type: object
              properties:
                scheme:
                  enum:
                    - cn-uscc
                    - us-ticker
                    - lei
                value:
                  type: string
                  minLength: 1
              required:
                - scheme
                - value
              additionalProperties: false
          additionalProperties: false
        mode:
          enum:
            - prospect
            - expansion
        asOf:
          type: string
        scope:
          enum:
            - subject-only
            - subject-and-subsidiaries
        icpDimensions:
          type: array
          items:
            type: object
            properties:
              key:
                enum:
                  - industry
                  - employeeBand
                  - revenueBand
                  - region
                  - exclusion
              expected:
                type: string
            required:
              - key
              - expected
            additionalProperties: false
        jurisdictionHint:
          enum:
            - CN
            - US
            - other
        claimedAccountRef:
          type: string
        claimedOwnerUserId:
          type: string
        workflowRunRef:
          type: string
      required:
        - subject
        - mode
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        error:
          type: object
          properties:
            code:
              enum:
                - INPUT_INVALID
                - ENTITY_AMBIGUOUS
                - ENTITY_NOT_FOUND
                - EXPANSION_REQUIRES_EXISTING_ACCOUNT
                - CALLER_NOT_AUTHORIZED
                - ALL_SOURCES_UNAVAILABLE
            detail:
              type: string
            candidates:
              type: array
              items:
                type: object
                properties:
                  legalName:
                    type: string
                  domain:
                    type: string
                  basis:
                    enum:
                      - registry-id
                      - domain
                      - legal-name
                      - brand-name
                required:
                  - legalName
                  - basis
                additionalProperties: false
              maxItems: 5
          required:
            - code
            - detail
          additionalProperties: false
        dossierId:
          type: string
          pattern: ^ci_[0-9a-f]{16}$
        mode:
          enum:
            - prospect
            - expansion
        asOf:
          type: string
        resolvedEntity:
          type: object
          properties:
            legalName:
              type: string
            aliases:
              type: array
              items:
                type: string
            domain:
              type: string
            registryId:
              type: object
              properties:
                scheme:
                  enum:
                    - cn-uscc
                    - us-ticker
                    - lei
                value:
                  type: string
              required:
                - scheme
                - value
              additionalProperties: false
            parentEntity:
              type: object
              properties:
                legalName:
                  type: string
                sourceRef:
                  type: string
              required:
                - legalName
                - sourceRef
              additionalProperties: false
            resolutionBasis:
              enum:
                - registry-id
                - domain
                - legal-name
                - brand-name
            scope:
              enum:
                - subject-only
                - subject-and-subsidiaries
          required:
            - legalName
            - aliases
            - resolutionBasis
            - scope
          additionalProperties: false
        internalRelationship:
          type: object
          properties:
            knowledgeRecords:
              type: object
              properties:
                status:
                  enum:
                    - found
                    - none-in-scope
                    - not-queried
                    - blocked
                items:
                  type: array
                  items:
                    type: object
                    properties:
                      sourceId:
                        type: string
                      versionId:
                        type: string
                      projectId:
                        type: string
                      lastRecordedAt:
                        type: string
                    required:
                      - sourceId
                      - versionId
                      - projectId
                      - lastRecordedAt
                    additionalProperties: false
              required:
                - status
              additionalProperties: false
              if:
                properties:
                  status:
                    enum:
                      - blocked
                      - not-queried
              then:
                not:
                  required:
                    - items
              else:
                required:
                  - items
            crmOwner:
              type: object
              properties:
                status:
                  enum:
                    - found
                    - none-in-scope
                    - not-queried
                    - blocked
                ownerUserId:
                  type: string
                accountId:
                  type: string
              required:
                - status
              additionalProperties: false
              if:
                properties:
                  status:
                    enum:
                      - blocked
                      - not-queried
              then:
                not:
                  anyOf:
                    - required:
                        - ownerUserId
                    - required:
                        - accountId
            openOpportunities:
              type: object
              properties:
                status:
                  enum:
                    - found
                    - none-in-scope
                    - not-queried
                    - blocked
                count:
                  type: number
              required:
                - status
              additionalProperties: false
              if:
                properties:
                  status:
                    enum:
                      - blocked
                      - not-queried
              then:
                not:
                  required:
                    - count
          required:
            - knowledgeRecords
            - crmOwner
            - openOpportunities
          additionalProperties: false
        facts:
          type: array
          items:
            type: object
            properties:
              factId:
                type: string
              dimension:
                enum:
                  - business
                  - size
                  - hq-and-footprint
                  - ownership-listing
                  - financials
                  - leadership-roles
              statement:
                type: string
              valueUnit:
                type: string
              periodLabel:
                type: string
              sources:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - public-web
                        - registry
                        - filing
                        - third-party-enrichment
                        - internal-knowledge
                    url:
                      type: string
                    sourceId:
                      type: string
                    versionId:
                      type: string
                    retrievedAt:
                      type: string
                    publishedAt:
                      type: string
                    contentHash:
                      type: string
                    readLevel:
                      enum:
                        - full-text
                        - snippet-only
                    independenceGroup:
                      type: string
                  required:
                    - kind
                    - retrievedAt
                    - publishedAt
                    - readLevel
                    - independenceGroup
                  additionalProperties: false
                minItems: 1
                contains:
                  properties:
                    readLevel:
                      const: full-text
            required:
              - factId
              - dimension
              - statement
              - sources
            additionalProperties: false
        signals:
          type: array
          items:
            type: object
            properties:
              signalId:
                type: string
              type:
                enum:
                  - funding
                  - leadership-change
                  - m-and-a
                  - expansion-geo
                  - layoff-or-restructure
                  - product-launch
                  - regulatory-event
                  - tender-or-rfp
                  - hiring-surge
                  - tech-adoption
              summary:
                type: string
              publishedAt:
                anyOf:
                  - type: string
                  - const: unknown
              freshness:
                enum:
                  - fresh
                  - aging
                  - stale
                  - undated
              sources:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - public-web
                        - registry
                        - filing
                        - third-party-enrichment
                        - internal-knowledge
                    url:
                      type: string
                    sourceId:
                      type: string
                    versionId:
                      type: string
                    retrievedAt:
                      type: string
                    publishedAt:
                      type: string
                    contentHash:
                      type: string
                    readLevel:
                      enum:
                        - full-text
                        - snippet-only
                    independenceGroup:
                      type: string
                  required:
                    - kind
                    - retrievedAt
                    - publishedAt
                    - readLevel
                    - independenceGroup
                  additionalProperties: false
            required:
              - signalId
              - type
              - summary
              - publishedAt
              - freshness
              - sources
            additionalProperties: false
        inferences:
          type: array
          items:
            type: object
            properties:
              inferenceId:
                type: string
              claim:
                type: string
              basedOn:
                type: array
                items:
                  type: string
                minItems: 1
              rule:
                type: string
            required:
              - inferenceId
              - claim
              - basedOn
              - rule
            additionalProperties: false
        fitEvidence:
          type: array
          items:
            type: object
            properties:
              key:
                type: string
              expected:
                type: string
              verdict:
                enum:
                  - matches
                  - conflicts
                  - unknown
              evidenceRefs:
                type: array
                items:
                  type: string
            required:
              - key
              - expected
              - verdict
              - evidenceRefs
            additionalProperties: false
        relevanceHooks:
          type: array
          items:
            type: object
            properties:
              hookId:
                type: string
              text:
                type: string
              basedOn:
                type: array
                items:
                  type: string
            required:
              - hookId
              - text
              - basedOn
            additionalProperties: false
          maxItems: 3
        internalFootprint:
          type: object
          properties:
            status:
              enum:
                - found
                - not-queried
                - blocked
            items:
              type: array
              items:
                type: object
                properties:
                  product:
                    type: string
                  unit:
                    type: string
                  sourceRef:
                    type: string
                required:
                  - product
                  - sourceRef
                additionalProperties: false
          required:
            - status
            - items
          additionalProperties: false
        newBuyingUnitSignals:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              change:
                type: string
              footprintGap:
                type: string
              basedOn:
                type: array
                items:
                  type: string
            required:
              - id
              - change
              - footprintGap
              - basedOn
            additionalProperties: false
        conflicts:
          type: array
          items:
            type: object
            properties:
              dimension:
                type: string
              refs:
                type: array
                items:
                  type: string
              note:
                type: string
            required:
              - dimension
              - refs
              - note
            additionalProperties: false
        coverage:
          type: array
          items:
            type: object
            properties:
              dimension:
                type: string
              status:
                enum:
                  - covered
                  - none-found
                  - not-queried
                  - blocked
              reason:
                enum:
                  - capability-not-wired
                  - capability-denied
                  - fetch-failed
                  - no-icp-config
                  - out-of-scope-by-policy
            required:
              - dimension
              - status
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              sourceRef:
                type: string
              note:
                type: string
            required:
              - sourceRef
              - note
            additionalProperties: false
      oneOf:
        - required:
            - dossierId
            - mode
            - asOf
            - resolvedEntity
            - internalRelationship
            - facts
            - signals
            - inferences
            - fitEvidence
            - relevanceHooks
            - conflicts
            - coverage
            - injectionFlags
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
            const: prospect
      then:
        not:
          anyOf:
            - required:
                - internalFootprint
            - required:
                - newBuyingUnitSignals
      else:
        properties:
          relevanceHooks:
            maxItems: 0
---

# 客户情报（S021）

> Work Skill · v2 实体编号 S021 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S021-customer-intelligence.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

在调用方当前有权读取的组织与公开资料范围内，把一个客户/账户研究请求变成有来源标注的账户情报（关系、上下文、可核验维度），区分「blank（查了没有）」与「not queried（没查）」，不猜测不可核验的维度。

开始检索前先锁定主体，优先使用登记标识，其次使用输入官网主域名，最后用法定名称或品牌名。输入提供主域名时，候选的主域名必须一致，并将 `resolutionBasis` 写为 `domain`（有更强的登记标识时按登记标识）。两个标识相互矛盾、没有一致候选时停止；仍有多个一致候选时返回 `ENTITY_AMBIGUOUS`，请调用方补充标识。

锁定后只检索或引用能归属目标主体的来源。默认范围为 `subject-only`，从事实、信号、钩子、缺口和备注中排除其他同名企业的域名和内容。输出的每条事实使用来源提供的原有 `sourceId`，引用能直接支持该事实的全文，并保留发布日期、读取日期和来源独立性分组。未经读取的维度标为 `not-queried`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S021-customer-intelligence.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S021-customer-intelligence.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：web.search、web.fetch、knowledge.search、knowledge.read
- optional：crm.read、enrichment.company.read、registry.cn.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/account-research/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/account-context/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）

## 使用本 Skill 的 Workflow

W011 Lead-to-Qualified（矩阵第 17 行）、W012 Prospect-to-Meeting（第 18 行）位于 S024 之后：net-new 模式做单家公司深度情报；D005 Sales Representative 可在聊天中直接调用做即席账户研究。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S021 的行；本文件不复述矩阵。
