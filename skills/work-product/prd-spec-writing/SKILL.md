---
name: prd-spec-writing
version: 1.0.3
capability_id: WX-WORK-S067
metadata:
  work:
    stableId: S067
    domain: "Product & Design"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional:
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/write-spec/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/writing-prds/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S067
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - draft
            - revise
            - readiness
        frameRef:
          type: object
          properties:
            skill:
              const: S064
            frameId:
              type: string
            version:
              type: number
          required:
            - skill
            - frameId
          additionalProperties: false
        direction:
          anyOf:
            - type: object
              properties:
                source:
                  const: S065
                mapId:
                  type: string
                version:
                  type: number
                oppId:
                  type: string
              required:
                - source
                - mapId
                - version
                - oppId
              additionalProperties: false
            - type: object
              properties:
                source:
                  const: caller
                text:
                  type: string
                  minLength: 1
                  maxLength: 300
              required:
                - source
                - text
              additionalProperties: false
        prdRef:
          type: object
          properties:
            documentId:
              type: string
            versionId:
              type: string
          required:
            - documentId
            - versionId
          additionalProperties: false
        changeRequest:
          type: string
          minLength: 1
          maxLength: 2000
        priorityRef:
          type: object
          properties:
            skill:
              const: S068
            proposalId:
              type: string
            version:
              type: number
          required:
            - skill
            - proposalId
            - version
          additionalProperties: false
        kpiRefs:
          type: array
          items:
            type: object
            properties:
              skill:
                const: S162
              kpiId:
                type: string
              goalId:
                type: string
            required:
              - skill
              - kpiId
              - goalId
            additionalProperties: false
          maxItems: 10
        evidenceRefs:
          type: array
          items:
            type: object
            properties:
              skill:
                const: S063
              synthesisId:
                type: string
            required:
              - skill
              - synthesisId
            additionalProperties: false
          maxItems: 5
        constraints:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              kind:
                enum:
                  - hard
                  - soft
            required:
              - text
              - kind
            additionalProperties: false
          maxItems: 20
        targetPlatforms:
          type: array
          items:
            enum:
              - web-desktop
              - web-mobile
              - ios
              - android
              - mini-program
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
        - locale
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: draft
          then:
            required:
              - frameRef
              - direction
            not:
              required:
                - prdRef
        - if:
            properties:
              mode:
                const: revise
          then:
            required:
              - prdRef
              - changeRequest
        - if:
            properties:
              mode:
                const: readiness
          then:
            required:
              - prdRef
            not:
              anyOf:
                - required:
                    - frameRef
                - required:
                    - direction
                - required:
                    - changeRequest
                - required:
                    - priorityRef
                - required:
                    - kpiRefs
                - required:
                    - evidenceRefs
                - required:
                    - constraints
                - required:
                    - targetPlatforms
                - required:
                    - market
    outputSchema:
      anyOf:
        - type: object
          properties:
            documentId:
              type: string
            baseVersionId:
              type: string
            status:
              const: draft
            skillVersion:
              type: string
            invokedVia:
              anyOf:
                - type: object
                  properties:
                    kind:
                      const: workflow
                    workflowId:
                      enum:
                        - W029
                        - W030
                    runId:
                      type: string
                  required:
                    - kind
                    - workflowId
                    - runId
                  additionalProperties: false
                - type: object
                  properties:
                    kind:
                      const: chat
                    agentVersionId:
                      type: string
                  required:
                    - kind
                    - agentVersionId
                  additionalProperties: false
            locale:
              enum:
                - zh-CN
                - en-US
            problem:
              type: object
              properties:
                frameRef:
                  type: string
                text:
                  type: string
              required:
                - frameRef
                - text
              additionalProperties: false
            direction:
              type: object
              properties:
                source:
                  enum:
                    - S065
                    - caller
                ref:
                  type: string
                text:
                  type: string
              required:
                - source
                - text
              additionalProperties: false
            goals:
              type: array
              items:
                type: object
                properties:
                  goalId:
                    type: string
                  outcome:
                    type: string
                  kpiRef:
                    type: string
                  metricPending:
                    type: boolean
                required:
                  - goalId
                  - outcome
                  - metricPending
                additionalProperties: false
              minItems: 1
              maxItems: 5
            nonGoals:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  reason:
                    enum:
                      - low-impact
                      - too-complex
                      - separate-initiative
                      - premature
                      - frame-excluded
                required:
                  - text
                  - reason
                additionalProperties: false
              minItems: 3
            requirements:
              type: array
              items:
                type: object
                properties:
                  requirementId:
                    type: string
                    pattern: ^REQ-\d+$
                  text:
                    type: string
                    maxLength: 1000
                  story:
                    type: object
                    properties:
                      text:
                        type: string
                      check:
                        type: object
                        properties:
                          specificActor:
                            type: boolean
                          noUiWidget:
                            type: boolean
                          hasBenefit:
                            type: boolean
                          notInternal:
                            type: boolean
                          small:
                            type: boolean
                        required:
                          - specificActor
                          - noUiWidget
                          - hasBenefit
                          - notInternal
                          - small
                        additionalProperties: false
                    required:
                      - text
                      - check
                    additionalProperties: false
                  rationale:
                    anyOf:
                      - type: object
                        properties:
                          kind:
                            const: evidence
                          findingIds:
                            type: array
                            items:
                              type: string
                            minItems: 1
                          ceiling:
                            enum:
                              - state
                              - likely
                              - preliminary
                              - hypothesis-only
                        required:
                          - kind
                          - findingIds
                          - ceiling
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            const: frame-struggle
                          index:
                            type: number
                        required:
                          - kind
                          - index
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            const: assumption
                        required:
                          - kind
                        additionalProperties: false
                  changeKind:
                    enum:
                      - new
                      - reworded
                      - semantics-changed
                  flags:
                    type: array
                    items:
                      const: implementationLeak
                  acceptance:
                    type: array
                    items:
                      type: object
                      properties:
                        criterionId:
                          type: string
                        given:
                          type: string
                        when:
                          type: string
                        then:
                          type: string
                        polarity:
                          enum:
                            - positive
                            - negative
                        verifiableBy:
                          enum:
                            - e2e
                            - unit
                            - manual-check
                            - analytics
                        goalId:
                          type: string
                      required:
                        - criterionId
                        - given
                        - when
                        - then
                        - polarity
                        - verifiableBy
                      additionalProperties: false
                      if:
                        properties:
                          verifiableBy:
                            const: analytics
                      then:
                        required:
                          - goalId
                    minItems: 1
                required:
                  - requirementId
                  - text
                  - rationale
                  - flags
                  - acceptance
                additionalProperties: false
            retired:
              type: array
              items:
                type: object
                properties:
                  requirementId:
                    type: string
                  reason:
                    type: string
                  retiredInVersion:
                    type: string
                required:
                  - requirementId
                  - reason
                  - retiredInVersion
                additionalProperties: false
            constraints:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  kind:
                    enum:
                      - hard
                      - soft
                required:
                  - text
                  - kind
                additionalProperties: false
            openQuestions:
              type: array
              items:
                type: object
                properties:
                  questionId:
                    type: string
                  text:
                    type: string
                  owner:
                    enum:
                      - engineering
                      - design
                      - legal
                      - data
                      - stakeholder
                  blocking:
                    type: boolean
                required:
                  - questionId
                  - text
                  - owner
                  - blocking
                additionalProperties: false
            timelineImpact:
              type: string
            complianceNotes:
              type: array
              items:
                type: object
                properties:
                  market:
                    enum:
                      - CN
                      - US
                  topic:
                    type: string
                  requirementIds:
                    type: array
                    items:
                      type: string
                required:
                  - market
                  - topic
                  - requirementIds
                additionalProperties: false
          required:
            - documentId
            - status
            - skillVersion
            - invokedVia
            - locale
            - problem
            - direction
            - goals
            - nonGoals
            - requirements
            - retired
            - constraints
            - openQuestions
            - complianceNotes
          additionalProperties: false
          if:
            not:
              required:
                - baseVersionId
          then:
            properties:
              requirements:
                items:
                  properties:
                    flags:
                      maxItems: 0
        - type: object
          properties:
            readinessId:
              type: string
            prdRef:
              type: object
              properties:
                documentId:
                  type: string
                versionId:
                  type: string
              required:
                - documentId
                - versionId
              additionalProperties: false
            status:
              enum:
                - ready
                - not-ready
            blockers:
              type: array
              items:
                type: object
                properties:
                  kind:
                    enum:
                      - blocking-question
                      - vague-criterion
                      - implementation-leak
                      - no-criterion
                      - metric-pending
                  ref:
                    type: string
                required:
                  - kind
                  - ref
                additionalProperties: false
          required:
            - readinessId
            - prdRef
            - status
            - blockers
          additionalProperties: false
          if:
            properties:
              status:
                const: ready
          then:
            properties:
              blockers:
                maxItems: 0
          else:
            properties:
              blockers:
                minItems: 1
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, FRAME_REF_NOT_FOUND, PRD_VERSION_NOT_FOUND, EVIDENCE_REF_NOT_FOUND, DIRECTION_REF_NOT_FOUND, KPI_REF_NOT_FOUND, FRAME_NOT_READY, DIRECTION_OUT_OF_FRAME, SCOPE_GROWTH_UNBALANCED, PRIORITY_MISMATCH, PRD_INCOMPLETE]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# PRD 撰写（S067）

> Work Skill · v2 实体编号 S067 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S067-prd-spec-writing.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

按引用读取问题框定/研究综合/机会地图/优先级/指标结果，产出验收条件用 Given/When/Then 的 PRD，范围蔓延需伴随删减或延期。

从已读取的 ProblemFrame 原样复制问题正文，按 `frameId@version` 写入 `problem.frameRef`。把每条 `outOfScope` 原样列入 `nonGoals`，理由统一为 `frame-excluded`。非目标总数至少三条；不足时，根据当前方向明确额外的范围边界，并标出相应理由。保留运行时提供的 `invokedVia`，缺少工作流回执时不要猜测工作流 ID。缺少已连线的指标定义时，用可验证的结果写目标，标记 `metricPending: true`，不要填写目标数值。

每条需求至少含一个正向 Given/When/Then 验收条件。需求用稳定的 `REQ-n` ID，条件用所属需求 ID 加 `.ACn`。用可观察行为替代「直观」「快速」等形容词。只有实际读取且可追溯的 findings 才进入证据理由。草稿状态保持 `draft`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S067-prd-spec-writing.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S067-prd-spec-writing.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read
- optional：sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
