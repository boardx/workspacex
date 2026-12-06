---
name: prospecting
description: 依据组织画像和可核验的企业证据构建目标公司名单。
version: 1.0.4
capability_id: WX-WORK-S024
metadata:
  work:
    stableId: S024
    domain: "Sales"
    riskClass: low
    dependencies:
      required:
        - "knowledge.search"
        - "knowledge.read"
        - "project.read"
        - "web.search"
        - "web.fetch"
      optional:
        - "crm.read"
        - "org.suppression.read"
        - "sandbox.exec"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "partner-built/common-room/skills/prospect/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "partner-built/apollo/skills/prospect/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S024
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - intake
            - net-new
        purpose:
          enum:
            - outreach
            - research-only
        icp:
          type: object
          properties:
            criteria:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  dimension:
                    enum:
                      - industry
                      - size
                      - geo
                      - tech
                      - org-type
                      - trigger
                      - other
                  predicate:
                    type: string
                  origin:
                    enum:
                      - evidence
                      - stated
                  evidenceRef:
                    type: object
                    properties:
                      sourceId:
                        type: string
                      versionId:
                        type: string
                      citationAnchor:
                        type: string
                      accessibleAt:
                        type: string
                    required:
                      - sourceId
                      - versionId
                      - citationAnchor
                      - accessibleAt
                    additionalProperties: false
                  required:
                    type: boolean
                required:
                  - id
                  - dimension
                  - predicate
                  - origin
                  - required
                additionalProperties: false
                if:
                  properties:
                    origin:
                      const: evidence
                then:
                  required:
                    - evidenceRef
              minItems: 1
              maxItems: 12
            exclusions:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  predicate:
                    type: string
                required:
                  - id
                  - predicate
                additionalProperties: false
              maxItems: 12
          required:
            - criteria
          additionalProperties: false
        seedCustomerRefs:
          type: array
          items:
            type: string
          maxItems: 50
        candidateSourceRef:
          type: string
        maxCandidates:
          type: integer
          minimum: 1
          maximum: 200
        asOf:
          type: string
        jurisdiction:
          enum:
            - CN
            - US
        locale:
          enum:
            - zh-CN
            - en-US
      required:
        - mode
        - purpose
        - icp
        - jurisdiction
        - locale
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        listId:
          type: string
        mode:
          enum:
            - intake
            - net-new
        purpose:
          enum:
            - outreach
            - research-only
        jurisdiction:
          enum:
            - CN
            - US
        asOf:
          type: string
        generatedAt:
          type: string
        icpEcho:
          type: object
          properties:
            criteria:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  dimension:
                    enum:
                      - industry
                      - size
                      - geo
                      - tech
                      - org-type
                      - trigger
                      - other
                  predicate:
                    type: string
                  origin:
                    enum:
                      - evidence
                      - stated
                  evidenceRef:
                    type: object
                    properties:
                      sourceId:
                        type: string
                      versionId:
                        type: string
                      citationAnchor:
                        type: string
                      accessibleAt:
                        type: string
                    required:
                      - sourceId
                      - versionId
                      - citationAnchor
                      - accessibleAt
                    additionalProperties: false
                  required:
                    type: boolean
                required:
                  - id
                  - dimension
                  - predicate
                  - origin
                  - required
                additionalProperties: false
            exclusions:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  predicate:
                    type: string
                required:
                  - id
                  - predicate
                additionalProperties: false
          required:
            - criteria
          additionalProperties: false
        suppressionStatus:
          enum:
            - checked
            - unchecked
        prospects:
          type: array
          items:
            type: object
            properties:
              prospectId:
                type: string
                pattern: ^pr_[0-9a-f]{16}$
              entity:
                type: object
                properties:
                  displayName:
                    type: string
                  legalName:
                    type: string
                  primaryDomain:
                    type: string
                  registryId:
                    type: string
                required:
                  - displayName
                additionalProperties: false
              resolution:
                const: resolved
              criteriaMatch:
                type: array
                items:
                  type: object
                  properties:
                    criterionId:
                      type: string
                    verdict:
                      enum:
                        - met
                        - not-met
                        - unknown
                    ref:
                      type: object
                      properties:
                        sourceId:
                          type: string
                        versionId:
                          type: string
                        citationAnchor:
                          type: string
                        accessibleAt:
                          type: string
                      required:
                        - sourceId
                        - versionId
                        - citationAnchor
                        - accessibleAt
                      additionalProperties: false
                  required:
                    - criterionId
                    - verdict
                  additionalProperties: false
                  if:
                    properties:
                      verdict:
                        enum:
                          - met
                          - not-met
                  then:
                    required:
                      - ref
              signals:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - funding
                        - hiring
                        - expansion
                        - tender
                        - leadership
                        - tech-change
                        - other
                    text:
                      type: string
                    observedAt:
                      type: string
                    stale:
                      type: boolean
                    ref:
                      type: object
                      properties:
                        sourceId:
                          type: string
                        versionId:
                          type: string
                        citationAnchor:
                          type: string
                        accessibleAt:
                          type: string
                      required:
                        - sourceId
                        - versionId
                        - citationAnchor
                        - accessibleAt
                      additionalProperties: false
                  required:
                    - kind
                    - text
                    - observedAt
                    - stale
                    - ref
                  additionalProperties: false
              personaSlots:
                type: array
                items:
                  type: object
                  properties:
                    function:
                      type: string
                    seniority:
                      type: string
                    why:
                      type: string
                    anchoredTo:
                      type: string
                  required:
                    - function
                    - seniority
                    - why
                    - anchoredTo
                  additionalProperties: false
                minItems: 1
                maxItems: 3
              existingRelationship:
                enum:
                  - none
                  - open-opportunity
                  - unchecked
              sourceLeadIds:
                type: array
                items:
                  type: string
              sourceRowRefs:
                type: array
                items:
                  type: integer
                  minimum: 1
                minItems: 1
                uniqueItems: true
              handoffReadiness:
                enum:
                  - ready
                  - needs-resolution
                  - blocked
              rank:
                type: number
            required:
              - prospectId
              - entity
              - resolution
              - criteriaMatch
              - signals
              - personaSlots
              - existingRelationship
              - handoffReadiness
              - rank
            additionalProperties: false
        excluded:
          type: array
          items:
            type: object
            properties:
              displayName:
                type: string
              reason:
                enum:
                  - do-not-contact
                  - competitor
                  - existing-customer
                  - restricted-industry
                  - exclusion-criterion
              exclusionId:
                type: string
              ref:
                type: object
                properties:
                  sourceId:
                    type: string
                  versionId:
                    type: string
                  citationAnchor:
                    type: string
                  accessibleAt:
                    type: string
                required:
                  - sourceId
                  - versionId
                  - citationAnchor
                  - accessibleAt
                additionalProperties: false
              sourceRowRefs:
                type: array
                items:
                  type: integer
                  minimum: 1
                minItems: 1
                uniqueItems: true
            required:
              - displayName
              - reason
            additionalProperties: false
        unresolved:
          type: array
          items:
            type: object
            properties:
              rawName:
                type: string
              resolution:
                enum:
                  - ambiguous
                  - not-found
              candidatesSeen:
                type: number
              sourceRowRefs:
                type: array
                items:
                  type: integer
                  minimum: 1
                minItems: 1
                uniqueItems: true
            required:
              - rawName
              - resolution
              - candidatesSeen
            additionalProperties: false
        coverageGaps:
          type: array
          items:
            type: object
            properties:
              reason:
                enum:
                  - icp-unvalidated
                  - crm-not-wired
                  - suppression-list-unavailable
                  - search-truncated
                  - retrieval-unavailable
                  - permission-denied
              detail:
                type: string
            required:
              - reason
              - detail
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              ref:
                type: object
                properties:
                  sourceId:
                    type: string
                  versionId:
                    type: string
                  citationAnchor:
                    type: string
                  accessibleAt:
                    type: string
                required:
                  - sourceId
                  - versionId
                  - citationAnchor
                  - accessibleAt
                additionalProperties: false
              note:
                type: string
            required:
              - ref
              - note
            additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - ICP_UNDERSPECIFIED
                - MODE_SOURCE_MISMATCH
                - ASOF_IN_FUTURE
                - SOURCE_DENIED
                - SOURCE_UNPARSEABLE
                - RETRIEVAL_UNAVAILABLE
                - LIST_SCHEMA_VIOLATION
            detail:
              type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - listId
            - mode
            - purpose
            - jurisdiction
            - asOf
            - generatedAt
            - icpEcho
            - suppressionStatus
            - prospects
            - excluded
            - unresolved
            - coverageGaps
            - injectionFlags
          not:
            required: [error]
        - required: [error]
          maxProperties: 1
      allOf:
        - if:
            required: [mode]
            properties:
              mode:
                const: intake
          then:
            properties:
              prospects:
                items:
                  required:
                    - sourceRowRefs
              excluded:
                items:
                  required:
                    - sourceRowRefs
              unresolved:
                items:
                  required:
                    - sourceRowRefs
          else:
            properties:
              prospects:
                items:
                  not:
                    required:
                      - sourceRowRefs
              excluded:
                items:
                  not:
                    required:
                      - sourceRowRefs
              unresolved:
                items:
                  not:
                    required:
                      - sourceRowRefs
        - if:
            properties:
              suppressionStatus:
                const: unchecked
              purpose:
                const: outreach
          then:
            properties:
              prospects:
                items:
                  properties:
                    handoffReadiness:
                      const: blocked
---

# 拓客名单构建（S024）

> Work Skill · v2 实体编号 S024 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S024-prospecting.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

产出可解释、可去重、可合规交接的候选目标公司名单（intake/net-new 两模式），只交付公司 + 目标角色槽位，不产出个人联系方式，不判定线索资格，不做深度情报。

当输入含 `seedCustomerRefs` 时，逐条读取本次获准的种子快照。用已授权的沙盒运行 `node /skills/prospecting/scripts/derive-seed-criteria.mjs`，从标准输入传入 `icp`、原 `seedCustomerRefs`、已读取的 `documents` 和本次证据核验时钟 `now`。将命令返回的 `criteria` 作为 `icpEcho.criteria`，保留原条件和引用。命令只从头部共同具备、尾部未出现的已核验事实推导新增条件。来源缺失、引用无法核实或沙盒执行失败时停止种子推导，报告未完成，避免补造条件。

为每个角色用原样复制的 ICP 条件 ID（从 `icpEcho.criteria` 中的 `id` 取值）或 `signals` 中从零开始的下标字符串填 `anchoredTo`。`why` 写出关联理由，`anchoredTo` 只放该 ID 或下标。输出前逐个检查引用能够在对应画像条件或该公司的信号中解析。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S024-prospecting.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S024-prospecting.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.search、knowledge.read、project.read、web.search、web.fetch
- optional：crm.read、org.suppression.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`partner-built/common-room/skills/prospect/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`partner-built/apollo/skills/prospect/SKILL.md`，commit `da38ec1ee89d…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

W011 Lead-to-Qualified（矩阵第 17 行）首位，`mode=intake`；W012 Prospect-to-Meeting（第 18 行）首位，`mode=net-new`；D005 可即席调用做候选名单。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S024 的行；本文件不复述矩阵。
