---
name: opportunity-mapping
version: 1.2.2
capability_id: WX-WORK-S065
metadata:
  work:
    stableId: S065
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
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/roadmap-update/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/continuous-discovery/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S065
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - build
            - revise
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
        outcome:
          type: object
          properties:
            actor:
              type: string
            behavior:
              type: string
            direction:
              enum:
                - increase
                - decrease
            window:
              type: string
          additionalProperties: false
        synthesisRefs:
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
        readoutRef:
          type: object
          properties:
            skill:
              const: S061
            planId:
              type: string
            planVersion:
              type: number
          required:
            - skill
            - planId
            - planVersion
          additionalProperties: false
        journeySteps:
          type: array
          items:
            type: string
          minItems: 3
          maxItems: 9
        seedOpportunities:
          type: array
          items:
            type: string
          maxItems: 15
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
        previousMapId:
          type: string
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
      anyOf:
        - required:
            - frameRef
        - required:
            - outcome
      allOf:
        - if:
            properties:
              mode:
                const: revise
          then:
            required:
              - previousMapId
    outputSchema:
      anyOf:
        - type: object
          properties:
            mapId:
              type: string
            version:
              type: number
            mode:
              enum:
                - build
                - revise
            locale:
              enum:
                - zh-CN
                - en-US
            market:
              enum:
                - CN
                - US
                - global
            root:
              type: object
              properties:
                outcome:
                  type: string
                source:
                  enum:
                    - S064-frame
                    - caller-outcome
                frameId:
                  type: string
                frameVersion:
                  type: number
                status:
                  enum:
                    - anchored
                    - unanchored
                divergenceNote:
                  type: string
              required:
                - outcome
                - source
                - status
              additionalProperties: false
            journey:
              type: object
              properties:
                steps:
                  type: array
                  items:
                    type: string
                source:
                  enum:
                    - caller
                    - inferred
              required:
                - steps
                - source
              additionalProperties: false
            evidenceBasis:
              type: object
              properties:
                synthesisIds:
                  type: array
                  items:
                    type: string
                anyProvisional:
                  type: boolean
                readout:
                  type: object
                  properties:
                    planId:
                      type: string
                    planVersion:
                      type: number
                  required:
                    - planId
                    - planVersion
                  additionalProperties: false
              required:
                - synthesisIds
                - anyProvisional
              additionalProperties: false
            opportunities:
              type: array
              items:
                type: object
                properties:
                  oppId:
                    type: string
                  parentId:
                    anyOf:
                      - type: string
                      - const: root
                  journeyStep:
                    type: string
                  statement:
                    type: string
                    maxLength: 120
                  grounding:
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
                            const: assumption
                        required:
                          - kind
                        additionalProperties: false
                  conflictWith:
                    type: string
                  tooAbstract:
                    type: boolean
                  retired:
                    type: object
                    properties:
                      byFindingIds:
                        type: array
                        items:
                          type: string
                    required:
                      - byFindingIds
                    additionalProperties: false
                  assessment:
                    type: object
                    properties:
                      evidenceStrength:
                        enum:
                          - high
                          - medium
                          - low
                          - unknown
                      severity:
                        enum:
                          - high
                          - medium
                          - low
                          - unknown
                      breadth:
                        type: object
                        properties:
                          level:
                            enum:
                              - high
                              - medium
                              - low
                              - unknown
                          fraction:
                            type: string
                          concentrated:
                            type: boolean
                        required:
                          - level
                          - concentrated
                        additionalProperties: false
                      outcomeLink:
                        enum:
                          - direct
                          - indirect
                          - unproven
                    required:
                      - evidenceStrength
                      - severity
                      - breadth
                      - outcomeLink
                    additionalProperties: false
                  solutions:
                    type: array
                    items:
                      type: object
                      properties:
                        solutionId:
                          type: string
                        text:
                          type: string
                        origin:
                          enum:
                            - S061-candidate
                            - user
                            - reclassified-from-opportunity
                        riskiestAssumption:
                          type: object
                          properties:
                            text:
                              type: string
                            category:
                              enum:
                                - desirability
                                - viability
                                - feasibility
                                - usability
                          required:
                            - text
                            - category
                          additionalProperties: false
                      required:
                        - solutionId
                        - text
                        - origin
                      additionalProperties: false
                required:
                  - oppId
                  - parentId
                  - statement
                  - grounding
                  - tooAbstract
                  - solutions
                additionalProperties: false
                if:
                  properties:
                    parentId:
                      const: root
                then:
                  required:
                    - journeyStep
            comparisons:
              type: array
              items:
                type: object
                properties:
                  parentId:
                    type: string
                  frontier:
                    type: array
                    items:
                      type: string
                  dominance:
                    type: array
                    items:
                      type: object
                      properties:
                        winner:
                          type: string
                        loser:
                          type: string
                        strictOn:
                          type: array
                          items:
                            enum:
                              - evidenceStrength
                              - breadth
                              - severity
                              - outcomeLink
                      required:
                        - winner
                        - loser
                        - strictOn
                      additionalProperties: false
                  tradeoffs:
                    type: array
                    items:
                      type: object
                      properties:
                        a:
                          type: string
                        b:
                          type: string
                        aAhead:
                          type: array
                          items:
                            enum:
                              - evidenceStrength
                              - breadth
                              - severity
                              - outcomeLink
                        bAhead:
                          type: array
                          items:
                            enum:
                              - evidenceStrength
                              - breadth
                              - severity
                              - outcomeLink
                      required:
                        - a
                        - b
                        - aAhead
                        - bAhead
                      additionalProperties: false
                required:
                  - parentId
                  - frontier
                  - dominance
                  - tradeoffs
                additionalProperties: false
            decision:
              type: object
              properties:
                status:
                  enum:
                    - proposed
                    - needs-choice
                    - insufficient-evidence
                proposedTarget:
                  type:
                    - string
                    - 'null'
                targetPath:
                  type: array
                  items:
                    type: string
                solutionCoverage:
                  enum:
                    - multiple
                    - single
                    - none
              required:
                - status
                - proposedTarget
                - targetPath
              additionalProperties: false
              if:
                properties:
                  status:
                    const: proposed
              then:
                properties:
                  proposedTarget:
                    type: string
                    minLength: 1
              else:
                properties:
                  proposedTarget:
                    type: 'null'
            unplaced:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  reason:
                    enum:
                      - solution-without-need
                      - hard-constraint
                      - off-outcome
                      - duplicate
                required:
                  - text
                  - reason
                additionalProperties: false
            researchQuestions:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  discriminates:
                    type: array
                    items:
                      type: string
                  suggestTo:
                    enum:
                      - S062
                      - S009
                required:
                  - text
                  - discriminates
                  - suggestTo
                additionalProperties: false
            changeLog:
              type: array
              items:
                type: object
                properties:
                  fromVersion:
                    type: number
                  change:
                    type: string
                  causeFindingIds:
                    type: array
                    items:
                      type: string
                required:
                  - fromVersion
                  - change
                  - causeFindingIds
                additionalProperties: false
            handoff:
              type: object
              properties:
                S067:
                  type: object
                  properties:
                    targetOpportunity:
                      type: string
                    evidenceFindingIds:
                      type: array
                      items:
                        type: string
                    alternativesConsidered:
                      type: array
                      items:
                        type: string
                  required:
                    - targetOpportunity
                    - evidenceFindingIds
                    - alternativesConsidered
                  additionalProperties: false
                S068:
                  type: object
                  properties:
                    solutionIds:
                      type: array
                      items:
                        type: string
                  required:
                    - solutionIds
                  additionalProperties: false
                solutionExpansionNeeded:
                  const: true
                S162:
                  type: object
                  properties:
                    outcome:
                      type: string
                  required:
                    - outcome
                  additionalProperties: false
              additionalProperties: false
          required:
            - mapId
            - version
            - mode
            - locale
            - market
            - root
            - journey
            - evidenceBasis
            - opportunities
            - comparisons
            - decision
            - unplaced
            - researchQuestions
            - changeLog
            - handoff
          additionalProperties: false
          allOf:
            - if:
                properties:
                  root:
                    properties:
                      status:
                        const: unanchored
              then:
                properties:
                  comparisons:
                    maxItems: 0
                  decision:
                    properties:
                      proposedTarget:
                        type: 'null'
            - if:
                properties:
                  decision:
                    properties:
                      status:
                        not:
                          const: proposed
              then:
                properties:
                  handoff:
                    maxProperties: 0
            - if:
                properties:
                  evidenceBasis:
                    properties:
                      anyProvisional:
                        const: true
              then:
                properties:
                  opportunities:
                    items:
                      properties:
                        assessment:
                          properties:
                            evidenceStrength:
                              not:
                                const: high
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, FRAME_REF_NOT_FOUND, FRAME_NOT_READY, SYNTHESIS_REF_NOT_FOUND, READOUT_REF_NOT_FOUND, PREVIOUS_MAP_NOT_FOUND, MAP_VERSION_STALE, EVIDENCE_EMPTY]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 机会地图（S065）

> Work Skill · v2 实体编号 S065 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S065-opportunity-mapping.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

把问题拆成结果→机会→解法→实验的四层机会树，机会必须能追溯到证据，不用 RICE/ICE 打分（那是 S068 的事）。

## 同层机会比较与交接

用已框定的上游问题作为根节点。区分来源明确的旅程与推断的旅程，顶层机会对应其中一个步骤。每个由证据支撑的机会只引用实际可读取的发现 ID。广度保留原样本分母，例如写「6/9 名参与者」；不外推总体比例。临时性证据限制证据强度。

对每组同父节点的机会，在获授权的只读计算环境中运行 `node scripts/compare-siblings.mjs < siblings.json`。输入 `parentId` 和对应的 `opportunities`，保留数组顺序。脚本比较证据强度、广度、严重程度和结果关联，输出逐对支配、权衡和未被支配的候选。`retired` 或暂无评估的条目不参与比较。

沿各层唯一的候选继续核对，只有最终节点具体、有效且有证据支持时才提议目标。多个候选无法区分时保留待选择，交接为空。已有目标但解法不到两个时，在交接标明 `solutionExpansionNeeded`。候选目标仍需要人工确认。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S065-opportunity-mapping.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S065-opportunity-mapping.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
