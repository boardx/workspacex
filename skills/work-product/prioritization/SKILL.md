---
name: prioritization
version: 1.0.3
capability_id: WX-WORK-S068
metadata:
  work:
    stableId: S068
    domain: "Product"
    riskClass: low
    dependencies:
      required: []
      optional:
        - knowledge.read
        - metrics.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/roadmap-update/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/roadmap-prioritization/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S068
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - solution-select
            - scope-cut
            - rerank
            - direct
        candidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
              kind:
                enum:
                  - solution
                  - requirement
                  - roadmap-item
              title:
                type: string
                maxLength: 80
              sourceRef:
                type: object
                properties:
                  skill:
                    enum:
                      - S065
                      - S067
                      - S069
                      - S142
                  artifactId:
                    type: string
                  itemId:
                    type: string
                required:
                  - skill
                  - artifactId
                  - itemId
                additionalProperties: false
              factors:
                type: object
                properties:
                  reach:
                    type: object
                    properties:
                      value:
                        type: number
                      unit:
                        type: string
                      source:
                        anyOf:
                          - type: object
                            properties:
                              kind:
                                const: metric-query
                              queryRef:
                                type: string
                            required:
                              - kind
                              - queryRef
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: contract
                              ref:
                                type: string
                            required:
                              - kind
                              - ref
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: estimate-by
                              principalId:
                                type: string
                            required:
                              - kind
                              - principalId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: synthesis-finding
                              synthesisId:
                                type: string
                              findingId:
                                type: string
                            required:
                              - kind
                              - synthesisId
                              - findingId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: appetite
                            required:
                              - kind
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: assumed
                            required:
                              - kind
                            additionalProperties: false
                    required:
                      - value
                      - source
                    additionalProperties: false
                  impact:
                    type: object
                    properties:
                      value:
                        type: number
                      unit:
                        type: string
                      source:
                        anyOf:
                          - type: object
                            properties:
                              kind:
                                const: metric-query
                              queryRef:
                                type: string
                            required:
                              - kind
                              - queryRef
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: contract
                              ref:
                                type: string
                            required:
                              - kind
                              - ref
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: estimate-by
                              principalId:
                                type: string
                            required:
                              - kind
                              - principalId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: synthesis-finding
                              synthesisId:
                                type: string
                              findingId:
                                type: string
                            required:
                              - kind
                              - synthesisId
                              - findingId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: appetite
                            required:
                              - kind
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: assumed
                            required:
                              - kind
                            additionalProperties: false
                    required:
                      - value
                      - source
                    additionalProperties: false
                  confidence:
                    type: object
                    properties:
                      value:
                        type: number
                      unit:
                        type: string
                      source:
                        anyOf:
                          - type: object
                            properties:
                              kind:
                                const: metric-query
                              queryRef:
                                type: string
                            required:
                              - kind
                              - queryRef
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: contract
                              ref:
                                type: string
                            required:
                              - kind
                              - ref
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: estimate-by
                              principalId:
                                type: string
                            required:
                              - kind
                              - principalId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: synthesis-finding
                              synthesisId:
                                type: string
                              findingId:
                                type: string
                            required:
                              - kind
                              - synthesisId
                              - findingId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: appetite
                            required:
                              - kind
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: assumed
                            required:
                              - kind
                            additionalProperties: false
                    required:
                      - value
                      - source
                    additionalProperties: false
                  effort:
                    type: object
                    properties:
                      value:
                        type: number
                      unit:
                        type: string
                      source:
                        anyOf:
                          - type: object
                            properties:
                              kind:
                                const: estimate-by
                              principalId:
                                type: string
                            required:
                              - kind
                              - principalId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: appetite
                            required:
                              - kind
                            additionalProperties: false
                    required:
                      - value
                      - source
                    additionalProperties: false
                  ease:
                    type: object
                    properties:
                      value:
                        type: number
                      unit:
                        type: string
                      source:
                        anyOf:
                          - type: object
                            properties:
                              kind:
                                const: metric-query
                              queryRef:
                                type: string
                            required:
                              - kind
                              - queryRef
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: contract
                              ref:
                                type: string
                            required:
                              - kind
                              - ref
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: estimate-by
                              principalId:
                                type: string
                            required:
                              - kind
                              - principalId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: synthesis-finding
                              synthesisId:
                                type: string
                              findingId:
                                type: string
                            required:
                              - kind
                              - synthesisId
                              - findingId
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: appetite
                            required:
                              - kind
                            additionalProperties: false
                          - type: object
                            properties:
                              kind:
                                const: assumed
                            required:
                              - kind
                            additionalProperties: false
                    required:
                      - value
                      - source
                    additionalProperties: false
                additionalProperties: false
              deadline:
                type: object
                properties:
                  date:
                    type: string
                  kind:
                    enum:
                      - regulatory
                      - contract
                      - certificate
                      - signed-commitment
                  evidenceRef:
                    type: string
                required:
                  - date
                  - kind
                  - evidenceRef
                additionalProperties: false
              dependsOn:
                type: array
                items:
                  type: string
              bucket:
                enum:
                  - incremental
                  - big-bet
                  - table-stakes
            required:
              - candidateId
              - kind
              - title
            additionalProperties: false
          minItems: 2
          maxItems: 150
        framework:
          enum:
            - RICE
            - ICE
            - MoSCoW
        appetite:
          type: object
          properties:
            amount:
              type: number
            unit:
              enum:
                - person-day
                - person-week
                - calendar-week
          required:
            - amount
            - unit
          additionalProperties: false
        topK:
          type: integer
          minimum: 3
          maximum: 10
        allowGapFill:
          type: boolean
        previousProposalRef:
          type: object
          properties:
            proposalId:
              type: string
            version:
              type: number
          required:
            - proposalId
            - version
          additionalProperties: false
        newInformation:
          type: array
          items:
            type: object
            properties:
              ref:
                type: string
              summary:
                type: string
            required:
              - ref
              - summary
            additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
        market:
          enum:
            - CN
            - US
            - global
      required:
        - mode
        - candidates
        - locale
      additionalProperties: false
    outputSchema:
      anyOf:
        - type: object
          properties:
            proposalId:
              type: string
            version:
              type: number
            status:
              const: proposed
            mode:
              enum:
                - solution-select
                - scope-cut
                - rerank
                - direct
            locale:
              enum:
                - zh-CN
                - en-US
            framework:
              type: object
              properties:
                used:
                  enum:
                    - RICE
                    - ICE
                    - MoSCoW
                requested:
                  type: string
                frameworkDowngrade:
                  type: object
                  properties:
                    reason:
                      const: reach-unsourced
                    sourcedShare:
                      type: string
                  required:
                    - reason
                    - sourcedShare
                  additionalProperties: false
              required:
                - used
              additionalProperties: false
            pinned:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  pinReason:
                    enum:
                      - regulatory
                      - contract
                      - certificate
                      - signed-commitment
                  deadline:
                    type: string
                  evidenceRef:
                    type: string
                  effortReserved:
                    type:
                      - number
                      - 'null'
                required:
                  - candidateId
                  - pinReason
                  - deadline
                  - effortReserved
                  - evidenceRef
                additionalProperties: false
            unestimated:
              type: array
              items:
                type: string
            bands:
              type: array
              items:
                type: object
                properties:
                  band:
                    type: integer
                    minimum: 1
                  members:
                    type: array
                    items:
                      type: object
                      properties:
                        candidateId:
                          type: string
                        score:
                          type: object
                          properties:
                            value:
                              type: number
                            display:
                              const: band-only
                          required:
                            - value
                            - display
                          additionalProperties: false
                        factors:
                          type: object
                          additionalProperties:
                            type: object
                            properties:
                              value:
                                type: number
                              source:
                                anyOf:
                                  - type: object
                                    properties:
                                      kind:
                                        const: metric-query
                                      queryRef:
                                        type: string
                                    required:
                                      - kind
                                      - queryRef
                                    additionalProperties: false
                                  - type: object
                                    properties:
                                      kind:
                                        const: contract
                                      ref:
                                        type: string
                                    required:
                                      - kind
                                      - ref
                                    additionalProperties: false
                                  - type: object
                                    properties:
                                      kind:
                                        const: estimate-by
                                      principalId:
                                        type: string
                                    required:
                                      - kind
                                      - principalId
                                    additionalProperties: false
                                  - type: object
                                    properties:
                                      kind:
                                        const: synthesis-finding
                                      synthesisId:
                                        type: string
                                      findingId:
                                        type: string
                                    required:
                                      - kind
                                      - synthesisId
                                      - findingId
                                    additionalProperties: false
                                  - type: object
                                    properties:
                                      kind:
                                        const: appetite
                                    required:
                                      - kind
                                    additionalProperties: false
                                  - type: object
                                    properties:
                                      kind:
                                        const: assumed
                                    required:
                                      - kind
                                    additionalProperties: false
                              unit:
                                type: string
                              cappedBy:
                                type: string
                            required:
                              - value
                              - source
                            additionalProperties: false
                        tie:
                          type: boolean
                        stable:
                          type: boolean
                        flipDriver:
                          type: object
                          properties:
                            factor:
                              type: string
                            direction:
                              enum:
                                - up
                                - down
                            newBand:
                              type: number
                          required:
                            - factor
                            - direction
                            - newBand
                          additionalProperties: false
                        dependencyLift:
                          type: object
                          properties:
                            liftedFor:
                              type: string
                          required:
                            - liftedFor
                          additionalProperties: false
                      required:
                        - candidateId
                        - score
                        - factors
                        - tie
                        - stable
                      additionalProperties: false
                required:
                  - band
                  - members
                additionalProperties: false
            cut:
              type: object
              properties:
                appetite:
                  type: object
                  properties:
                    amount:
                      type: number
                    unit:
                      enum:
                        - person-day
                        - person-week
                        - calendar-week
                  required:
                    - amount
                    - unit
                  additionalProperties: false
                used:
                  type: number
                must:
                  type: array
                  items:
                    type: string
                should:
                  type: array
                  items:
                    type: string
                could:
                  type: array
                  items:
                    type: string
                wont:
                  type: array
                  items:
                    type: object
                    properties:
                      candidateId:
                        type: string
                      wontReason:
                        enum:
                          - over-appetite
                          - low-band
                          - dependency-blocked
                          - superseded
                    required:
                      - candidateId
                      - wontReason
                    additionalProperties: false
                selected:
                  type: string
              required:
                - appetite
                - used
                - must
                - should
                - could
                - wont
              additionalProperties: false
            portfolio:
              type: object
              properties:
                share:
                  type: object
                  properties:
                    incremental:
                      type: string
                    big-bet:
                      type: string
                    table-stakes:
                      type: string
                    unclassified:
                      type: string
                  required:
                    - incremental
                    - big-bet
                    - table-stakes
                    - unclassified
                  additionalProperties: false
                portfolioWarning:
                  enum:
                    - single-bucket
                    - no-big-bet
              required:
                - share
              additionalProperties: false
            changes:
              type: array
              items:
                type: object
                properties:
                  candidateId:
                    type: string
                  fromBand:
                    type:
                      - number
                      - 'null'
                  toBand:
                    type:
                      - number
                      - 'null'
                  changeCause:
                    type: string
                    pattern: ^(?:new-evidence:.+|estimate-revised:.+|deadline-changed|dependency-changed|strategy-shift:.+)$
                  displacedBy:
                    type: array
                    items:
                      type: string
                required:
                  - candidateId
                  - fromBand
                  - toBand
                  - changeCause
                additionalProperties: false
            notices:
              type: array
              items:
                type: string
            unexplainedChangeReverted:
              type: array
              items:
                type: string
            handoff:
              type: object
              properties:
                S067:
                  type: object
                  properties:
                    solutionId:
                      type: string
                  required:
                    - solutionId
                  additionalProperties: false
                S070:
                  type: object
                  properties:
                    mustIds:
                      type: array
                      items:
                        type: string
                    shouldIds:
                      type: array
                      items:
                        type: string
                  required:
                    - mustIds
                    - shouldIds
                  additionalProperties: false
                S069:
                  type: object
                  properties:
                    bandOrder:
                      type: array
                      items:
                        type: array
                        items:
                          type: string
                  required:
                    - bandOrder
                  additionalProperties: false
              additionalProperties: false
          required:
            - proposalId
            - version
            - status
            - mode
            - locale
            - framework
            - pinned
            - unestimated
            - bands
            - portfolio
            - handoff
          additionalProperties: false
          if:
            properties:
              mode:
                not:
                  const: solution-select
          then:
            properties:
              cut:
                not:
                  required:
                    - selected
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, MIXED_GRANULARITY, DEPENDENCY_CYCLE, APPETITE_REQUIRED, PREVIOUS_PROPOSAL_NOT_FOUND, PROPOSAL_VERSION_STALE, SOURCE_REF_NOT_FOUND, ESTIMATOR_UNVERIFIED, PINNED_EXCEEDS_APPETITE]
                cycle:
                  type: array
                  items:
                    type: string
                  minItems: 1
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 优先级排序（S068）

> Work Skill · v2 实体编号 S068 · 领域 Product
> 依据 `requirements/work-stack-v2/skills/S068-prioritization.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

RICE/MoSCoW/ICE 打分与装箱，改序必须回答「什么变了、为腾位挤掉了什么」，不做 backlog 的写删除（那是 S142 的写动作）。

## 评分前选定框架

1. 先排除钉住的候选和缺少有效 Effort 的候选。用剩余候选总数作分母，分子为具有可溯源 Reach 的候选数。一项候选只计一次。用授权指标查询或合同证据确认 Reach；指标查询结果优先于调用方填写的数值。
2. 只有 Reach 覆盖率达到 80% 才能使用 RICE。显式请求 RICE 仍受此门槛约束。低于门槛时保留 `framework.requested = "RICE"`，在常规排名中设 `framework.used = "ICE"`，并设置 `frameworkDowngrade.reason = "reach-unsourced"`、`sourcedShare` 为原始计数格式 `分子/分母`。`scope-cut` 使用 MoSCoW 并在档内按可用模型排序。
3. ICE 按 Impact、Confidence、Ease 三项的算术均值计分。保留输入中的证据类型，在每个 `bands[].members[].factors` 中省略 `reach`，并在展示中省略覆盖人数。原有 Effort 仍可用于投入核算。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S068-prioritization.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S068-prioritization.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read, metrics.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
