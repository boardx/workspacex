---
name: knowledge-capture
version: 1.0.4
capability_id: WX-WORK-S016
metadata:
  work:
    stableId: S016
    domain: "Shared"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - knowledge.search
        - project.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "customer-support/skills/kb-article/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "enterprise-search/skills/knowledge-synthesis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/remember/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S016
    inputSchema:
      type: object
      properties:
        captureContext:
          enum:
            - sweep
            - policy-change
            - onboarding
            - postmortem
            - ad-hoc
        sources:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
              sourceVersionId:
                type: string
              sourceKind:
                enum:
                  - chat-thread
                  - meeting-record
                  - document
                  - project-evidence
                  - policy-version
                  - postmortem
              observedAt:
                type: string
                format: date-time
            required:
              - sourceId
              - sourceVersionId
              - sourceKind
              - observedAt
            additionalProperties: false
          minItems: 1
          maxItems: 20
        upstream:
          type: object
          properties:
            policyDelta:
              type: object
              properties:
                reviewRef:
                  type: string
              required:
                - reviewRef
              additionalProperties: false
            rootCauseRef:
              type: string
            dedupeLedgerRef:
              type: string
            onboardingQaRef:
              type: string
          additionalProperties: false
        domainProfile:
          enum:
            - general
            - clinical-ops
            - legal-policy
            - engineering-ops
        locale:
          enum:
            - zh-CN
            - en-US
        orgTimezoneOffsetMinutes:
          type: number
        maxRecords:
          type: integer
          maximum: 50
      required:
        - captureContext
        - sources
        - locale
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        error:
          type: object
          properties:
            code:
              const: CAPTURE_INPUT_INVALID
            detail:
              type: string
          required:
            - code
            - detail
          additionalProperties: false
        proposalId:
          type: string
        captureContext:
          enum:
            - sweep
            - policy-change
            - onboarding
            - postmortem
            - ad-hoc
        maxLayer:
          enum:
            - personal
            - project
            - org
        records:
          type: array
          items:
            type: object
            properties:
              recordId:
                type: string
              sourceId:
                type: string
              sourceVersionId:
                type: string
              observedAt:
                type: string
              entityRefs:
                type: array
                items:
                  type: string
              entityUnresolved:
                type: array
                items:
                  type: string
              statement:
                type: string
                maxLength: 500
              captureKind:
                enum:
                  - decision
                  - fact
                  - definition
                  - procedure
                  - lesson
                  - policy-rule
                  - open-question
                  - commitment-pointer
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    quote:
                      type: string
                      maxLength: 280
                    anchor:
                      type: string
                    stance:
                      enum:
                        - supporting
                        - contradicting
                  required:
                    - quote
                    - anchor
                    - stance
                  additionalProperties: false
                contains:
                  properties:
                    stance:
                      const: supporting
              withinSourceSupersedes:
                type: array
                items:
                  type: object
                  properties:
                    quote:
                      type: string
                    anchor:
                      type: string
                  required:
                    - quote
                    - anchor
                  additionalProperties: false
              validFrom:
                type: string
              validUntil:
                type: string
              reviewTriggers:
                type: array
                items:
                  anyOf:
                    - type: object
                      properties:
                        kind:
                          const: by-date
                        at:
                          type: string
                      required:
                        - kind
                        - at
                      additionalProperties: false
                    - type: object
                      properties:
                        kind:
                          const: on-event
                        event:
                          enum:
                            - same-component-incident
                            - policy-superseded
                            - owner-left
                      required:
                        - kind
                        - event
                      additionalProperties: false
              proposedLayer:
                enum:
                  - personal
                  - project
                  - org
              intent:
                enum:
                  - new
                  - update-existing
                  - coexist
              existingCandidates:
                type: array
                items:
                  type: object
                  properties:
                    claimId:
                      type: string
                    statement:
                      type: string
                    reason:
                      type: string
                  required:
                    - claimId
                    - statement
                    - reason
                  additionalProperties: false
              writePath:
                enum:
                  - memory-card:remember
                  - promote:project
                  - promote:org
                  - proposed-unwired
              reviewer:
                type: object
                properties:
                  kind:
                    enum:
                      - user
                      - role
                  ref:
                    type: string
                required:
                  - kind
                  - ref
                additionalProperties: false
            required:
              - recordId
              - sourceId
              - sourceVersionId
              - observedAt
              - entityRefs
              - statement
              - captureKind
              - evidence
              - validFrom
              - reviewTriggers
              - proposedLayer
              - intent
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    captureKind:
                      enum:
                        - open-question
                        - commitment-pointer
                then:
                  not:
                    required:
                      - writePath
                else:
                  required:
                    - writePath
              - if:
                  required:
                    - writePath
                  properties:
                    proposedLayer:
                      const: org
                then:
                  properties:
                    writePath:
                      const: promote:org
        dropped:
          type: array
          items:
            type: object
            properties:
              unitRef:
                type: string
                pattern: '^(?:source:[a-f0-9]{24}(?::[0-9]+)?|dropped:[1-9][0-9]*)(?![\s\S])'
              reason:
                enum:
                  - no-verbatim-support
                  - sensitive-not-capturable
                  - not-durable
                  - opinion-only
                  - source-not-readable
            required:
              - unitRef
              - reason
            additionalProperties: false
        gaps:
          type: array
          items:
            type: object
            properties:
              question:
                type: string
              askedIn:
                type: object
                properties:
                  sourceId:
                    type: string
                  anchor:
                    type: string
                required:
                  - sourceId
                  - anchor
                additionalProperties: false
              reason:
                enum:
                  - no-authoritative-answer
                  - answer-contradicted
            required:
              - question
              - askedIn
              - reason
            additionalProperties: false
        blockers:
          type: array
          items:
            type: object
            properties:
              recordId:
                type: string
              code:
                enum:
                  - CAPTURE_INPUT_INVALID
                  - CAPTURE_SOURCE_NOT_VISIBLE
                  - CAPTURE_SOURCE_VERSION_GONE
                  - CAPTURE_UPSTREAM_MISSING
                  - CAPTURE_LAYER_NOT_PERMITTED
                  - CAPTURE_WRITE_PATH_UNWIRED
                  - CAPTURE_SENSITIVE_BLOCKED
                  - CAPTURE_TIMEZONE_UNAVAILABLE
              detail:
                type: string
            required:
              - code
              - detail
            additionalProperties: false
        generatedAt:
          type: string
      oneOf:
        - required:
            - proposalId
            - captureContext
            - maxLayer
            - records
            - dropped
            - gaps
            - blockers
            - generatedAt
          not:
            required:
              - error
        - required:
            - error
          maxProperties: 1
      additionalProperties: false
      allOf:
        - if:
            properties:
              maxLayer:
                const: personal
          then:
            properties:
              records:
                items:
                  properties:
                    proposedLayer:
                      const: personal
        - if:
            properties:
              maxLayer:
                const: project
          then:
            properties:
              records:
                items:
                  properties:
                    proposedLayer:
                      enum:
                        - personal
                        - project
---

# 知识捕获（S016）

> Work Skill · v2 实体编号 S016 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S016-knowledge-capture.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

「这件事以后还会有人需要知道——把它变成一条能被查到、能被核验、能被推翻的组织知识提案」。输入是一段已经发生过的工作痕迹（会议记录、复盘、政策新旧版、入职问答、项目对话），输出是一组原子化的捕获记录（每条一句可独立成立的陈述 + 原话锚点 + 适用范围 + 建议写入层级 + 失效条件），以及一张交给人确认的写入提案。

会议一句话同时包含已定的决议、未来承诺和负责人时，将决议与承诺分别捕获。会议中用确定语气选定产品或技术方案的陈述归为 `decision`（如明确采纳某个升级版本），即使没有「决定」前缀。已发生的可核验观察归为 `fact`。陈述提到的实体若在来源元数据里有唯一匹配，将其现有 ID 原样复制到 `entityRefs`。未来动作保留其原句，用 `commitment-pointer` 且省略 `writePath`，交由 S017 处理。负责人标识不单独生成记录，也不进入陈述、证据引文、备注或任务字段。

每条证据引用该记录对应的最小连续原话。对于 `commitment-pointer`，`statement` 与对应支持引文逐字一致，取承诺分句本身，去掉分句间的分隔标点，保留原有时间措辞。以来源正文为准计算 `offset:起点-终点`，从零开始，终点不包含在引文内，按原文的 JavaScript 字符串下标计算。提交前用正文切片核对引文、来源 ID 和版本。

丢弃项只保留原因和匿名引用。模型为每个丢弃项使用本提案内的顺序号 `dropped:1`、`dropped:2`、……。确定性执行入口可提供格式符合 Schema 的匿名来源引用。禁止将来源原始 ID、标题、原话或身份标识拼入 `dropped[].unitRef`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S016-knowledge-capture.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S016-knowledge-capture.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、knowledge.search、project.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`customer-support/skills/kb-article/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`enterprise-search/skills/knowledge-synthesis/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot`（`skills/remember/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S016 的行；本文件不复述矩阵。
