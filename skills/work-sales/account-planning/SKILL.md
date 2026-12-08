---
name: account-planning
version: 1.0.3
capability_id: WX-WORK-S023
metadata:
  work:
    stableId: S023
    domain: "Sales"
    riskClass: low
    dependencies:
      required: []
      optional:
        - "crm.read"
        - "knowledge.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/account-plan/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/gtm-enterprise-account-planning/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S023
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - plan
            - opportunity-framing
            - deal-context
            - retention
            - expansion
        accountId:
          type: string
        hierarchy:
          enum:
            - this-account-only
            - with-children
        asOf:
          type: string
        horizon:
          enum:
            - quarter
            - half
            - year
        jurisdiction:
          enum:
            - CN
            - US
            - other
        currency:
          type: string
          pattern: ^[A-Z]{3}$
        s021DossierRef:
          type: string
        s035ResultRef:
          type: string
        s033RadarRef:
          type: string
        opportunityId:
          type: string
        meetingRecordRef:
          type: string
        priorPlanRef:
          type: string
        productLineMap:
          type: array
          items:
            type: object
            properties:
              product:
                type: string
              productLine:
                type: string
            required:
              - product
              - productLine
            additionalProperties: false
        uploadedRows:
          type: array
          items:
            type: object
            properties:
              fileId:
                type: string
              fileVersionId:
                type: string
              kind:
                enum:
                  - footprint
                  - opportunities
                  - contacts
            required:
              - fileId
              - fileVersionId
              - kind
            additionalProperties: false
        evidence:
          type: array
          items:
            type: object
            properties:
              evidenceRef:
                type: string
              kind:
                enum:
                  - transcript
                  - email
                  - customer-doc
                  - qbr
                  - public-filing
              quote:
                type: string
              occurredAt:
                type: string
              speakerRole:
                enum:
                  - customer
                  - seller
                  - unknown
              direction:
                enum:
                  - inbound
                  - outbound
                  - two-way
              contactRef:
                type: string
              buyingUnit:
                type: string
            required:
              - evidenceRef
              - kind
              - quote
              - occurredAt
              - speakerRole
              - direction
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    kind:
                      const: public-filing
                then:
                  properties:
                    speakerRole:
                      const: customer
                    direction:
                      const: inbound
              - if:
                  properties:
                    direction:
                      const: outbound
                then:
                  properties:
                    speakerRole:
                      not:
                        const: customer
        claimedOwnerUserId:
          type: string
        claimedTeamId:
          type: string
        workflowRunRef:
          type: string
        tunables:
          type: object
          properties:
            goalFreshnessDays:
              type: integer
              minimum: 30
              maximum: 730
            engagementWindowDays:
              type: integer
              minimum: 14
              maximum: 365
            maxActions:
              type: integer
              minimum: 1
              maximum: 20
          additionalProperties: false
      required:
        - mode
        - accountId
        - asOf
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        ok:
          const: false
        error:
          type: object
          properties:
            code:
              enum:
                - S023_INPUT_INVALID
                - S023_SCOPE_FORBIDDEN
                - S023_REF_OUT_OF_SCOPE
                - S023_ACCOUNT_MISMATCH
                - S023_FOOTPRINT_REQUIRED
                - S023_UPSTREAM_NOT_READY
                - S023_SOURCE_UNAVAILABLE
                - S023_SELF_CHECK_FAILED
            retryable:
              type: boolean
            detail:
              type: string
          required:
            - code
            - retryable
            - detail
          additionalProperties: false
        planId:
          type: string
          pattern: ^ap_[0-9a-f]{16}$
        skillVersion:
          type: string
        mode:
          enum:
            - plan
            - opportunity-framing
            - deal-context
            - retention
            - expansion
        accountId:
          type: string
        asOf:
          type: string
        horizon:
          type: object
          properties:
            kind:
              enum:
                - quarter
                - half
                - year
            start:
              type: string
            end:
              type: string
          required:
            - kind
            - start
            - end
          additionalProperties: false
        scopeVerified:
          type: object
          properties:
            basis:
              enum:
                - server-verified
                - caller-supplied
            readerRole:
              enum:
                - owner
                - team-manager
                - workflow-grant
            droppedChildAccountIds:
              type: array
              items:
                type: string
          required:
            - basis
            - readerRole
            - droppedChildAccountIds
          additionalProperties: false
        sourceCoverage:
          type: array
          items:
            type: object
            properties:
              source:
                enum:
                  - crm
                  - s021
                  - s033
                  - s035
                  - uploaded
                  - evidence
                  - prior-plan
              status:
                enum:
                  - used
                  - not-queried
                  - blocked
                  - not-provided
              reason:
                type: string
            required:
              - source
              - status
            additionalProperties: false
        footprint:
          type: array
          items:
            type: object
            properties:
              sourceAccountId:
                type: string
              id:
                type: string
              buyingUnit:
                type: string
              product:
                type: string
              quantity:
                type:
                  - number
                  - 'null'
              unit:
                type: string
              frameworkAgreement:
                type: boolean
              termEnd:
                type:
                  - string
                  - 'null'
              annualValue:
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
              basis:
                enum:
                  - crm
                  - contract-upload
                  - s021-internal-footprint
                  - caller-declared
              sourceRef:
                type: string
            required:
              - id
              - buyingUnit
              - product
              - quantity
              - unit
              - frameworkAgreement
              - termEnd
              - annualValue
              - basis
              - sourceRef
            additionalProperties: false
        customerGoals:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              text:
                type: string
              statedBy:
                enum:
                  - customer-person
                  - customer-public-filing
              evidenceRefs:
                type: array
                items:
                  type: string
                minItems: 1
              stale:
                type: boolean
            required:
              - id
              - text
              - statedBy
              - evidenceRefs
              - stale
            additionalProperties: false
        hypotheses:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              kind:
                const: inferred-goal
              text:
                type: string
              basedOn:
                type: array
                items:
                  type: string
            required:
              - id
              - kind
              - text
              - basedOn
            additionalProperties: false
        coverage:
          type: array
          items:
            type: object
            properties:
              buyingUnit:
                type: string
              roles:
                type: object
                properties:
                  economic-buyer:
                    type: object
                    properties:
                      state:
                        enum:
                          - covered
                          - known-not-engaged
                          - unknown
                      contactRefs:
                        type: array
                        items:
                          type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                    required:
                      - state
                      - contactRefs
                      - evidenceRefs
                    additionalProperties: false
                  champion:
                    type: object
                    properties:
                      state:
                        enum:
                          - covered
                          - known-not-engaged
                          - unknown
                      contactRefs:
                        type: array
                        items:
                          type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                    required:
                      - state
                      - contactRefs
                      - evidenceRefs
                    additionalProperties: false
                  technical-evaluator:
                    type: object
                    properties:
                      state:
                        enum:
                          - covered
                          - known-not-engaged
                          - unknown
                      contactRefs:
                        type: array
                        items:
                          type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                    required:
                      - state
                      - contactRefs
                      - evidenceRefs
                    additionalProperties: false
                  user-lead:
                    type: object
                    properties:
                      state:
                        enum:
                          - covered
                          - known-not-engaged
                          - unknown
                      contactRefs:
                        type: array
                        items:
                          type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                    required:
                      - state
                      - contactRefs
                      - evidenceRefs
                    additionalProperties: false
                  procurement:
                    type: object
                    properties:
                      state:
                        enum:
                          - covered
                          - known-not-engaged
                          - unknown
                      contactRefs:
                        type: array
                        items:
                          type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                    required:
                      - state
                      - contactRefs
                      - evidenceRefs
                    additionalProperties: false
                  exec-sponsor:
                    type: object
                    properties:
                      state:
                        enum:
                          - covered
                          - known-not-engaged
                          - unknown
                      contactRefs:
                        type: array
                        items:
                          type: string
                      evidenceRefs:
                        type: array
                        items:
                          type: string
                    required:
                      - state
                      - contactRefs
                      - evidenceRefs
                    additionalProperties: false
                required:
                  - economic-buyer
                  - champion
                  - technical-evaluator
                  - user-lead
                  - procurement
                  - exec-sponsor
                additionalProperties: false
              singleThreaded:
                type: boolean
            required:
              - buyingUnit
              - roles
              - singleThreaded
            additionalProperties: false
        whitespace:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              buyingUnit:
                type: string
              product:
                type: string
              scores:
                type: object
                properties:
                  goalAlignment:
                    enum:
                      - 0
                      - 1
                      - 2
                      - 3
                  accessPath:
                    enum:
                      - 0
                      - 1
                      - 2
                      - 3
                  adjacency:
                    enum:
                      - 0
                      - 1
                      - 2
                      - 3
                  timingSignal:
                    enum:
                      - 0
                      - 1
                      - 2
                      - 3
                required:
                  - goalAlignment
                  - accessPath
                  - adjacency
                  - timingSignal
                additionalProperties: false
              scoreBasis:
                type: object
                properties:
                  goalAlignment:
                    type: object
                    properties:
                      ref:
                        type:
                          - string
                          - 'null'
                    required:
                      - ref
                    additionalProperties: false
                  accessPath:
                    type: object
                    properties:
                      coverageCell:
                        type:
                          - string
                          - 'null'
                      footprintId:
                        type: string
                    required:
                      - coverageCell
                    additionalProperties: false
                  adjacency:
                    type: object
                    properties:
                      footprintId:
                        type:
                          - string
                          - 'null'
                      productLineRef:
                        type: string
                    required:
                      - footprintId
                    additionalProperties: false
                  timingSignal:
                    type: object
                    properties:
                      signalRef:
                        type:
                          - string
                          - 'null'
                    required:
                      - signalRef
                    additionalProperties: false
                required:
                  - goalAlignment
                  - accessPath
                  - adjacency
                  - timingSignal
                additionalProperties: false
              total:
                type: number
              status:
                enum:
                  - hypothesis
                  - parked
              whyNot:
                type: array
                items:
                  type: string
              evidenceRefs:
                type: array
                items:
                  type: string
            required:
              - id
              - buyingUnit
              - product
              - scores
              - scoreBasis
              - total
              - status
              - whyNot
              - evidenceRefs
            additionalProperties: false
        openOpportunities:
          type: array
          items:
            type: object
            properties:
              sourceAccountId:
                type: string
              opportunityId:
                type: string
              buyingUnit:
                type: string
              product:
                type: string
              stage:
                type: string
              closeDate:
                type:
                  - string
                  - 'null'
              lastCustomerSideActivityAt:
                type:
                  - string
                  - 'null'
              staleOpportunity:
                type: boolean
              conflict:
                const: duplicate
            required:
              - opportunityId
              - buyingUnit
              - product
              - stage
              - closeDate
              - lastCustomerSideActivityAt
              - staleOpportunity
            additionalProperties: false
        framingProposal:
          type: object
          properties:
            decision:
              enum:
                - create-new
                - merge-into
                - hold
            mergeTarget:
              type: string
            evidenceRefs:
              type: array
              items:
                type: string
            rationale:
              type: string
          required:
            - decision
            - evidenceRefs
            - rationale
          additionalProperties: false
        timingSignals:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              kind:
                enum:
                  - s021-signal
                  - budget-cycle
                  - tender
                  - s033-renewal-window
              sourceRef:
                type: string
              date:
                type: string
              buyingUnit:
                type:
                  - string
                  - 'null'
              note:
                type: string
            required:
              - id
              - kind
              - sourceRef
              - date
              - buyingUnit
              - note
            additionalProperties: false
        productLineMap:
          type: array
          items:
            type: object
            properties:
              product:
                type: string
              productLine:
                type: string
            required:
              - product
              - productLine
            additionalProperties: false
        risks:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              kind:
                enum:
                  - competitor-incumbent
                  - renewal-exposure
                  - champion-change
                  - org-change
              text:
                type: string
              evidenceRefs:
                type: array
                items:
                  type: string
              upstreamRef:
                type: string
            required:
              - id
              - kind
              - text
              - evidenceRefs
            additionalProperties: false
        healthRef:
          anyOf:
            - type: object
              properties:
                s035ResultId:
                  type: string
                overall:
                  enum:
                    - green
                    - amber
                    - red
                    - insufficient-evidence
              required:
                - s035ResultId
                - overall
              additionalProperties: false
            - const: not-provided
        expansionGate:
          type: object
          properties:
            s035ResultId:
              type: string
            readiness:
              enum:
                - ready
                - conditional
                - blocked
            blockedBy:
              type: array
              items:
                type: string
          required:
            - s035ResultId
            - readiness
            - blockedBy
          additionalProperties: false
        blockers:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              source:
                const: s035
              dimension:
                type: string
              s035ResultId:
                type: string
            required:
              - id
              - source
              - dimension
              - s035ResultId
            additionalProperties: false
        actions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              type:
                enum:
                  - multithread
                  - exec-sponsor-meeting
                  - discovery-call
                  - qbr
                  - create-opportunity-proposal
                  - handoff-to-s032
                  - handoff-to-s036
                  - retention-offer-review
                  - crm-field-update-proposal
              ownerId:
                type: string
              dueBy:
                type: string
              linkedTo:
                type: array
                items:
                  type: string
                minItems: 1
              status:
                const: proposed
              contentOriginated:
                type: boolean
              crmChange:
                type: object
                properties:
                  field:
                    type: string
                  before:
                    type:
                      - string
                      - 'null'
                  after:
                    type: string
                  evidenceRefs:
                    type: array
                    items:
                      type: string
                required:
                  - field
                  - before
                  - after
                  - evidenceRefs
                additionalProperties: false
            required:
              - id
              - type
              - ownerId
              - dueBy
              - linkedTo
              - status
              - contentOriginated
            additionalProperties: false
        truncatedActions:
          type: number
        diff:
          type: array
          items:
            type: object
            properties:
              kind:
                enum:
                  - added
                  - removed
                  - score-changed
                  - coverage-changed
                  - overdue
                  - carried-over
                  - dropped
              targetId:
                type: string
              note:
                type: string
            required:
              - kind
              - targetId
              - note
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              evidenceRef:
                type: string
              note:
                type: string
            required:
              - evidenceRef
              - note
            additionalProperties: false
        execSummary:
          type: array
          items:
            type: string
          maxItems: 5
      oneOf:
        - required:
            - planId
            - skillVersion
            - mode
            - accountId
            - asOf
            - horizon
            - scopeVerified
            - sourceCoverage
            - footprint
            - customerGoals
            - hypotheses
            - coverage
            - timingSignals
            - productLineMap
            - risks
            - healthRef
            - blockers
            - actions
            - truncatedActions
            - injectionFlags
            - execSummary
          not:
            anyOf:
              - required:
                  - ok
              - required:
                  - error
        - required:
            - ok
            - error
          maxProperties: 2
      additionalProperties: false
      allOf:
        - if:
            required:
              - mode
            properties:
              mode:
                const: expansion
          then:
            required:
              - expansionGate
          else:
            properties:
              whitespace:
                items:
                  properties:
                    status:
                      not:
                        const: parked
        - if:
            required:
              - expansionGate
            properties:
              expansionGate:
                properties:
                  readiness:
                    const: blocked
          then:
            properties:
              actions:
                items:
                  properties:
                    type:
                      not:
                        const: handoff-to-s036
              blockers:
                minItems: 1
              whitespace:
                items:
                  properties:
                    status:
                      const: parked
---

# 客户计划（S023）

> Work Skill · v2 实体编号 S023 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S023-account-planning.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

按七段顺序（snapshot → goals → where we are → stakeholder coverage → opportunity map → risks → action plan）产出单账户计划；转写/邮件内容只作提议不直接写回；MAP 三周未更新标记为陈旧。

## 证据与拓展计划核对

先建立计划中的购买单元、客户目标、角色覆盖、产品足迹和时点信号，再生成对应白区。`evidenceRefs`、`sourceRef` 只引用本次有权限读取的原始来源标识；`scoreBasis` 引用计划中可复算的目标、角色格、足迹或信号 ID。

每个白区项的 `total` 为四个因子之和。目标关联以可核实的业务对应关系选证。来源允许时，直接指向本单元且不早于 90 天的 S021 信号计 3 分，时间范围内本单元的预算、招标或续约计 2 分，90 天内仅指向整个账户的 S021 信号计 1 分，无有效信号计 0 分。合作足迹、接触路径和时点分别选择满足实体文档档位的最高分来源。无已知接触路径时记 0，`coverageCell` 为 null，并省略该格的 `footprintId`。跨购买单元已核实的同产品足迹计 3 分，仅填写实际引用的 `footprintId`；只有依靠同购买单元跨产品的产品线档位时才填 `productLineRef`。核对分数与 `scoreBasis` 一致，并在 `whyNot` 写清还缺什么。

拓展准入状态来自可读取的 S035 结果。已就绪且有可推进的白区时，提出指向该白区 ID 的 `handoff-to-s036` 动作；条件准入时写明待满足条件。阻塞时把白区全部标为 `parked`，动作只指向相应的阻塞项。每条行动保持 `proposed`，到期日在计划时间范围内，且 `linkedTo` 引用本计划中的对象。摘要逐条包含能回链的 `[对象ID]`。只有 `opportunity-framing` 模式输出 `framingProposal`。有重复的开放商机先提议归并，只有归并时才给出字符串 `mergeTarget`。提议 `create-new` 前须有客户侧入站或双向的需求证据，否则使用 `hold`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S023-account-planning.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S023-account-planning.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：crm.read、knowledge.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/account-plan/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot`（`skills/gtm-enterprise-account-planning/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

W013 Meeting-to-Opportunity（矩阵第 19 行）G1 三选一之一；W014 Opportunity-to-Close（第 20 行）首位；D005 白名单内可即席调用。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S023 的行；本文件不复述矩阵。
