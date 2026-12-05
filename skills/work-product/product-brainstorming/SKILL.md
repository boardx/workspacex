---
name: product-brainstorming
version: 1.0.3
capability_id: WX-WORK-S066
metadata:
  work:
    stableId: S066
    domain: "Product & Design"
    riskClass: low
    dependencies:
      required: []
      optional:
        - knowledge.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/product-brainstorming/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/idea-validation/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S066
    inputSchema:
      type: object
      properties:
        problemStatement:
          type: string
          minLength: 1
          maxLength: 500
        problemFramingRef:
          type: object
          properties:
            skill:
              const: S064
            artifactId:
              type: string
          required:
            - skill
            - artifactId
          additionalProperties: false
        groundingRefs:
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
              source:
                type: string
            required:
              - text
              - kind
            additionalProperties: false
          maxItems: 20
        seedIdeas:
          type: array
          items:
            type: string
          maxItems: 10
        mode:
          enum:
            - full
            - diverge-only
            - stress-test
        minIdeas:
          type: integer
          minimum: 6
          maximum: 20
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
        - problemStatement
        - locale
      additionalProperties: false
    outputSchema:
      definitions:
        technique:
          enum:
            - hmw
            - analogy
            - inversion
            - decomposition
            - hat-switch
            - scamper:S
            - scamper:C
            - scamper:A
            - scamper:M
            - scamper:P
            - scamper:E
            - scamper:R
            - reverse-brainstorm
            - user-supplied
      anyOf:
        - type: object
          properties:
            sessionId:
              type: string
            locale:
              enum:
                - zh-CN
                - en-US
            mode:
              enum:
                - full
                - diverge-only
                - stress-test
            framing:
              type: object
              properties:
                statement:
                  type: string
                status:
                  enum:
                    - ok
                    - solution-in-disguise
                    - too-broad
                impliedProblems:
                  type: array
                  items:
                    type: string
                divergenceNote:
                  type: string
                marketHints:
                  type: array
                  items:
                    type: string
                hardConstraints:
                  type: array
                  items:
                    type: string
                softConstraints:
                  type: array
                  items:
                    type: string
              required:
                - statement
                - status
                - hardConstraints
                - softConstraints
              additionalProperties: false
              if:
                properties:
                  status:
                    const: solution-in-disguise
              then:
                required:
                  - impliedProblems
            hmw:
              type: array
              items:
                type: object
                properties:
                  hmwId:
                    type: string
                  text:
                    type: string
                  check:
                    type: object
                    properties:
                      hasActor:
                        type: boolean
                      hasOutcome:
                        type: boolean
                      notSolution:
                        type: boolean
                    required:
                      - hasActor
                      - hasOutcome
                      - notSolution
                    additionalProperties: false
                required:
                  - hmwId
                  - text
                  - check
                additionalProperties: false
            ideas:
              type: array
              items:
                type: object
                properties:
                  ideaId:
                    type: string
                  title:
                    type: string
                    maxLength: 40
                  mechanism:
                    type: string
                    maxLength: 200
                  technique:
                    $ref: '#/definitions/technique'
                  fromHmwId:
                    type: string
                  axes:
                    type: object
                    properties:
                      scope:
                        enum:
                          - tweak
                          - bet
                      approach:
                        enum:
                          - product
                          - process
                          - policy
                      timing:
                        enum:
                          - quick
                          - long
                      valence:
                        enum:
                          - add
                          - subtract
                          - invert
                    required:
                      - scope
                      - approach
                      - timing
                      - valence
                    additionalProperties: false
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
                        required:
                          - kind
                          - findingIds
                          - ceiling
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            const: speculative
                        required:
                          - kind
                        additionalProperties: false
                  hardConstraintConflict:
                    type: string
                  mergedFrom:
                    type: array
                    items:
                      type: string
                  author:
                    oneOf:
                      - type: object
                        properties:
                          kind:
                            const: agent
                        required:
                          - kind
                        additionalProperties: false
                      - type: object
                        properties:
                          kind:
                            const: user
                          userId:
                            type: string
                        required:
                          - kind
                          - userId
                        additionalProperties: false
                required:
                  - ideaId
                  - title
                  - mechanism
                  - technique
                  - axes
                  - grounding
                  - author
                additionalProperties: false
            divergence:
              type: object
              properties:
                count:
                  type: integer
                  minimum: 0
                axisCoverage:
                  type: object
                  properties:
                    scope:
                      type: array
                      items:
                        enum:
                          - tweak
                          - bet
                    approach:
                      type: array
                      items:
                        enum:
                          - product
                          - process
                          - policy
                    timing:
                      type: array
                      items:
                        enum:
                          - quick
                          - long
                    valence:
                      type: array
                      items:
                        enum:
                          - add
                          - subtract
                          - invert
                  required:
                    - scope
                    - approach
                    - timing
                    - valence
                  additionalProperties: false
                techniqueShare:
                  type: object
                  propertyNames:
                    $ref: '#/definitions/technique'
                  additionalProperties:
                    type: number
                    minimum: 0
                    maximum: 1
                hasSubtract:
                  type: boolean
                hasInvert:
                  type: boolean
                shortfall:
                  type: object
                  properties:
                    target:
                      type: integer
                      minimum: 0
                    reached:
                      type: integer
                      minimum: 0
                  required:
                    - target
                    - reached
                  additionalProperties: false
              required:
                - count
                - axisCoverage
                - techniqueShare
                - hasSubtract
                - hasInvert
              additionalProperties: false
            provocations:
              type: array
              items:
                type: object
                properties:
                  ideaId:
                    type: string
                  kind:
                    enum:
                      - who-hates-it
                      - opposite-true
                      - 10x
                      - what-we-miss
                  text:
                    type: string
                required:
                  - ideaId
                  - kind
                  - text
                additionalProperties: false
            shortlist:
              type: array
              items:
                type: object
                properties:
                  ideaIds:
                    type: array
                    items:
                      type: string
                  theme:
                    type: string
                  whyInteresting:
                    type: string
                  userChampioned:
                    type: boolean
                  riskiestAssumption:
                    type: object
                    properties:
                      text:
                        type: string
                      category:
                        enum:
                          - user
                          - problem
                          - solution
                          - business
                          - feasibility
                          - adoption
                    required:
                      - text
                      - category
                    additionalProperties: false
                  cheapestTest:
                    type: object
                    properties:
                      form:
                        enum:
                          - fake-door
                          - concierge
                          - wizard-of-oz
                          - paper-prototype
                          - data-pull
                          - 5-interviews
                          - desk-research
                      signal:
                        enum:
                          - commitment
                          - stated-interest
                      weakSignal:
                        type: boolean
                    required:
                      - form
                      - signal
                      - weakSignal
                    additionalProperties: false
                    if:
                      properties:
                        signal:
                          const: stated-interest
                    then:
                      properties:
                        weakSignal:
                          const: true
                  handoff:
                    type: object
                    properties:
                      to:
                        const: S071
                      hypothesis:
                        type: string
                    required:
                      - to
                      - hypothesis
                    additionalProperties: false
                required:
                  - ideaIds
                  - theme
                  - whyInteresting
                  - userChampioned
                  - riskiestAssumption
                  - cheapestTest
                  - handoff
                additionalProperties: false
              maxItems: 3
            parked:
              type: array
              items:
                type: object
                properties:
                  ideaId:
                    type: string
                  reason:
                    enum:
                      - soft-constraint
                      - duplicate-theme
                      - hard-constraint
                      - user-deferred
                required:
                  - ideaId
                  - reason
                additionalProperties: false
            researchQuestions:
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
                required:
                  - text
                  - suggestTo
                additionalProperties: false
          required:
            - sessionId
            - locale
            - mode
            - framing
            - hmw
            - ideas
            - divergence
            - provocations
            - shortlist
            - parked
            - researchQuestions
          additionalProperties: false
          allOf:
            - if:
                properties:
                  mode:
                    const: diverge-only
              then:
                properties:
                  shortlist:
                    maxItems: 0
            - if:
                properties:
                  framing:
                    properties:
                      status:
                        const: solution-in-disguise
              then:
                properties:
                  ideas:
                    maxItems: 0
                  shortlist:
                    maxItems: 0
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, FRAMING_REF_NOT_FOUND, GROUNDING_REF_NOT_FOUND, GROUNDING_ACCESS_DENIED, DIVERGENCE_INCOMPLETE, STRESS_TEST_NO_SEED]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 产品头脑风暴（S066）

> Work Skill · v2 实体编号 S066 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S066-product-brainstorming.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

Frame→Diverge→Provoke→Converge→Capture 五段节奏发散生成解法，强制含一个「反着做」与一个「做减法」方向，产出可审计留档。

## 先判断问题是否已被写成解法

- 如果输入要求增加、改造或移除某个具体功能，先判断它是否同时说明了受影响的人、场景和可观察的困难。只有功能请求时，将原始陈述保存在 `framing.statement`，将 `framing.status` 设为 `solution-in-disguise`。
- 在 `framing.impliedProblems` 填写有待确认的问题，每一项直接描述可观察的困难。优先写出能解释该请求的直接问题，再列出其他合理成因。例如，要求增加审批催办时，先列出「审批等待时间长」，再考虑「审批人不知道有待办」。这些是候选问题，交给用户或 S064 确认。
- 当前轮停在问题框定，返回空的 `ideas` 和 `shortlist`。等真实问题确认后才发散。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S066-product-brainstorming.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S066-product-brainstorming.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
