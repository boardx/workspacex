---
name: problem-framing
version: 1.2.2
capability_id: WX-WORK-S064
metadata:
  work:
    stableId: S064
    domain: "Product & Design"
    riskClass: low
    dependencies:
      required: []
      optional:
        - knowledge.read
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
    evalSuiteId: S064
    inputSchema:
      type: object
      properties:
        rawInput:
          type: string
          minLength: 1
          maxLength: 2000
        locale:
          enum:
            - zh-CN
            - en-US
        synthesisRefs:
          type: array
          items:
            type: object
            properties:
              skill:
                const: S063
              synthesisId:
                type: string
            additionalProperties: false
            required:
              - skill
              - synthesisId
          maxItems: 5
        metricContext:
          type: object
          properties:
            name:
              type: string
            direction:
              enum:
                - down
                - up
                - flat
            window:
              type: string
            source:
              type: string
          additionalProperties: false
          required:
            - name
            - direction
            - window
        chosenProblemIndex:
          type: integer
          minimum: 0
        previousFrameId:
          type: string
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
            additionalProperties: false
            required:
              - text
              - kind
          maxItems: 20
        market:
          enum:
            - CN
            - US
            - global
      additionalProperties: false
      required:
        - rawInput
        - locale
      dependencies:
        chosenProblemIndex:
          - previousFrameId
    outputSchema:
      anyOf:
        - type: object
          properties:
            frameId:
              type: string
            previousFrameId:
              type: string
            version:
              type: integer
              minimum: 1
            status:
              enum:
                - draft
                - needs-choice
                - too-broad
                - solution-in-disguise
            locale:
              enum:
                - zh-CN
                - en-US
            intake:
              type: object
              properties:
                kind:
                  enum:
                    - feature-request
                    - complaint
                    - metric-signal
                    - synthesis
                    - vague-idea
              additionalProperties: false
              required:
                - kind
            strippedSolution:
              type: object
              properties:
                original:
                  type: string
                impliedProblems:
                  type: array
                  items:
                    type: string
              additionalProperties: false
              required:
                - original
                - impliedProblems
            actor:
              type: object
              properties:
                role:
                  type: string
                situation:
                  type: string
                scale:
                  type: string
              additionalProperties: false
              required:
                - role
                - situation
            struggle:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  grounding:
                    oneOf:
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
                        additionalProperties: false
                        required:
                          - kind
                          - findingIds
                          - ceiling
                      - type: object
                        properties:
                          kind:
                            const: assumption
                        additionalProperties: false
                        required:
                          - kind
                additionalProperties: false
                required:
                  - text
                  - grounding
              minItems: 1
            costOfInaction:
              type: object
              properties:
                user:
                  type: string
                business:
                  type: string
                trust:
                  type: string
              additionalProperties: false
              required:
                - user
                - business
                - trust
            inScope:
              type: array
              items:
                type: string
              minItems: 1
            outOfScope:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  reason:
                    type: string
                additionalProperties: false
                required:
                  - text
                  - reason
              minItems: 2
            outcomeSignals:
              type: array
              items:
                type: string
              minItems: 1
              maxItems: 3
            falsifiers:
              type: array
              items:
                type: string
            parentProblem:
              type: string
            alternativeFrames:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  discriminatingQuestion:
                    type: string
                additionalProperties: false
                required:
                  - text
                  - discriminatingQuestion
            statement:
              type: string
            openQuestions:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  suggestTo:
                    enum:
                      - S062
                      - S009
                additionalProperties: false
                required:
                  - text
                  - suggestTo
            handoff:
              type: object
              properties:
                S065:
                  type: object
                  properties:
                    rootProblem:
                      type: string
                  additionalProperties: false
                  required:
                    - rootProblem
                S066:
                  type: object
                  properties:
                    problemStatement:
                      type: string
                  additionalProperties: false
                  required:
                    - problemStatement
                S067:
                  type: object
                  properties:
                    problemSection:
                      type: string
                  additionalProperties: false
                  required:
                    - problemSection
              additionalProperties: false
          additionalProperties: false
          required:
            - frameId
            - version
            - status
            - locale
            - intake
            - actor
            - struggle
            - costOfInaction
            - inScope
            - outOfScope
            - outcomeSignals
            - falsifiers
            - alternativeFrames
            - statement
            - openQuestions
            - handoff
          allOf:
            - if:
                properties:
                  intake:
                    properties:
                      kind:
                        const: feature-request
              then:
                required:
                  - strippedSolution
            - if:
                properties:
                  status:
                    const: draft
              then:
                properties:
                  falsifiers:
                    minItems: 1
                  alternativeFrames:
                    minItems: 1
            - if:
                properties:
                  status:
                    enum:
                      - needs-choice
                      - solution-in-disguise
                      - too-broad
              then:
                properties:
                  handoff:
                    maxProperties: 0
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, SYNTHESIS_REF_NOT_FOUND, PREVIOUS_FRAME_NOT_FOUND, REENTRY_STATE_INVALID, FRAME_INCOMPLETE]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 问题框定（S064）

> Work Skill · v2 实体编号 S064 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S064-problem-framing.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

把一个入口（功能名/问题陈述/用户请求/模糊想法）写成与解法无关的问题陈述，含受影响主体、频率、不解决的代价与证据引用。

## 未决问题与版本核对

收到功能请求时，按原文登记 `strippedSolution.original`，再列出可能对应的实际困难。若多个候选都没有足以区分的证据，保留候选并返回 `needs-choice`。问题陈述写清仍待验证的困难，不带入原功能名，不把推测标成已有证据。非 `draft` 状态的 `handoff` 是空对象；只有框定为 `draft` 才把同一份陈述交给三个下游阶段。

在有权限的只读计算环境中，对原始输入运行 `node scripts/frame-id.mjs < frame-input.json`。文件包含 `input`，修订时另包含服务端已核实的 `previousFrame`。若重入时指定候选，使用该上一版记录的原始功能请求，保留候选索引和版本链。按计算结果填写 `frameId`，不从改写后的陈述生成 ID。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S064-problem-framing.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S064-problem-framing.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 固定版本执行方法

执行[专业方法与真实性检查](references/method.md)。该引用为本版本包内正文，不依赖运行环境访问仓库文档。

方法来源及版本变更见[来源记录](references/upstream.md)。只有包与角色/Workflow 的服务端审核、发布和固定版本回执完成后，才可声称 verified 或实际启用；本源文件不授予权限。
