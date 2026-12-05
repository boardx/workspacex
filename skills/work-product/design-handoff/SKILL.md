---
name: design-handoff
version: 1.0.3
capability_id: WX-WORK-S076
metadata:
  work:
    stableId: S076
    domain: "Product / Design"
    riskClass: low
    dependencies:
      required:
        - design.read
        - knowledge.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "design/skills/design-handoff/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "openai/skills"
        path: "skills/.curated/figma-implement-design/SKILL.md"
        commit: "49f948faa9258a0c61caceaf225e179651397431"
        license: "Figma Developer Terms"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S076
    inputSchema:
      definitions:
        state:
          enum:
            - default
            - pressed
            - disabled
            - loading
            - focus
            - filled
            - error
            - 'off'
            - 'on'
            - indeterminate
            - indeterminate-progress
            - max-length
            - empty
            - populated
            - overflow
            - single-point
            - loaded
            - failed
            - selected
            - unselected
            - open
            - dismiss
            - '0'
            - intermediate
            - 100%
            - long-content
            - 99+
      type: object
      properties:
        designProjectId:
          type: string
        prototypeVersionId:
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
        prdRequirements:
          type: array
          items:
            type: object
            properties:
              requirementId:
                type: string
                pattern: ^[A-Z][A-Z0-9]*-\d+$
              text:
                type: string
                maxLength: 1000
              priority:
                enum:
                  - must
                  - should
                  - could
                  - wont
            required:
              - requirementId
              - text
            additionalProperties: false
          minItems: 1
          maxItems: 200
        stateAnnotations:
          type: array
          items:
            type: object
            properties:
              nodeId:
                type: string
              state:
                $ref: '#/definitions/state'
              description:
                type: string
                maxLength: 500
            required:
              - nodeId
              - state
              - description
            additionalProperties: false
        targetPlatforms:
          type: array
          items:
            enum:
              - web-desktop
              - web-mobile
              - ios
              - android
              - mini-program
          minItems: 1
        locales:
          type: array
          items:
            type: string
            minLength: 1
          minItems: 1
        jurisdiction:
          enum:
            - CN
            - US
            - both
      required:
        - designProjectId
        - prdRef
        - prdRequirements
        - targetPlatforms
        - locales
      additionalProperties: false
    outputSchema:
      definitions:
        state:
          enum:
            - default
            - pressed
            - disabled
            - loading
            - focus
            - filled
            - error
            - 'off'
            - 'on'
            - indeterminate
            - indeterminate-progress
            - max-length
            - empty
            - populated
            - overflow
            - single-point
            - loaded
            - failed
            - selected
            - unselected
            - open
            - dismiss
            - '0'
            - intermediate
            - 100%
            - long-content
            - 99+
      anyOf:
        - type: object
          properties:
            designProjectId:
              type: string
            prototypeVersionId:
              type: string
            designFingerprint:
              type: string
              pattern: ^[0-9a-f]{64}$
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
            tokens:
              type: object
              properties:
                theme:
                  enum:
                    - light
                    - dark
                accent:
                  enum:
                    - neutral
                    - blue
                    - violet
                    - teal
                    - green
                    - amber
                    - rose
                    - slate
                brand:
                  type:
                    - string
                    - 'null'
                font:
                  enum:
                    - sans
                    - serif
                    - rounded
                    - mono
                radius:
                  enum:
                    - sharp
                    - default
                    - round
                density:
                  enum:
                    - compact
                    - default
                    - comfortable
              required:
                - theme
                - accent
                - brand
                - font
                - radius
                - density
              additionalProperties: false
            screens:
              type: array
              items:
                type: object
                properties:
                  screenIndex:
                    type: number
                  frame:
                    type: string
                  nodes:
                    type: array
                    items:
                      type: object
                      properties:
                        nodeId:
                          type: string
                        type:
                          enum:
                            - stack
                            - card
                            - navbar
                            - text
                            - button
                            - input
                            - image
                            - list
                            - divider
                            - spacer
                            - tabs
                            - badge
                            - avatar
                            - bottomnav
                            - switch
                            - checkbox
                            - chip
                            - progress
                            - stat
                            - hero
                            - grid
                            - table
                            - chart
                            - select
                            - radio
                            - overlay
                            - section
                            - footer
                            - board
                            - html
                        requirementIds:
                          type: array
                          items:
                            type: string
                        states:
                          type: array
                          items:
                            type: object
                            properties:
                              state:
                                $ref: '#/definitions/state'
                              source:
                                enum:
                                  - shown
                                  - annotation
                                  - prd
                              spec:
                                type: string
                            required:
                              - state
                              - source
                              - spec
                            additionalProperties: false
                      required:
                        - nodeId
                        - type
                        - requirementIds
                        - states
                      additionalProperties: false
                required:
                  - screenIndex
                  - frame
                  - nodes
                additionalProperties: false
            navigation:
              type: array
              items:
                type: object
                properties:
                  fromScreen:
                    type: number
                  fromNodeId:
                    type: string
                  item:
                    type: number
                  toScreen:
                    type: number
                required:
                  - fromScreen
                  - fromNodeId
                  - toScreen
                additionalProperties: false
            rawValues:
              type: array
              items:
                type: object
                properties:
                  where:
                    type: string
                  value:
                    type: string
                  disposition:
                    enum:
                      - map-to-existing
                      - token-gap
                  mapTo:
                    type: string
                required:
                  - where
                  - value
                  - disposition
                additionalProperties: false
            acceptanceCriteria:
              type: array
              items:
                type: object
                properties:
                  criterionId:
                    type: string
                    pattern: ^AC-[0-9]+$
                  requirementId:
                    type: string
                  screenIndex:
                    type: number
                  nodeIds:
                    type: array
                    items:
                      type: string
                  state:
                    $ref: '#/definitions/state'
                  given:
                    type: string
                  when:
                    type: string
                  then:
                    type: string
                required:
                  - criterionId
                  - requirementId
                  - screenIndex
                  - nodeIds
                  - given
                  - when
                  - then
                additionalProperties: false
            uncoveredRequirements:
              type: array
              items:
                type: string
            untracedElements:
              type: array
              items:
                type: object
                properties:
                  screenIndex:
                    type: number
                  nodeId:
                    type: string
                required:
                  - screenIndex
                  - nodeId
                additionalProperties: false
            workItemDrafts:
              type: array
              items:
                type: object
                properties:
                  draftId:
                    type: string
                  kind:
                    enum:
                      - vertical-slice
                      - shared-component
                  title:
                    type: string
                    maxLength: 120
                  requirementIds:
                    type: array
                    items:
                      type: string
                  screenIndexes:
                    type: array
                    items:
                      type: number
                  nodeIds:
                    type: array
                    items:
                      type: string
                  criterionIds:
                    type: array
                    items:
                      type: string
                required:
                  - draftId
                  - kind
                  - title
                  - requirementIds
                  - screenIndexes
                  - nodeIds
                  - criterionIds
                additionalProperties: false
            blockers:
              type: array
              items:
                type: object
                properties:
                  kind:
                    enum:
                      - SCREEN_NOT_DRAWN
                      - OPEN_DESIGN_COMMENT
                      - LINK_TARGET_OUT_OF_RANGE
                      - UNREACHABLE_SCREEN
                  ref:
                    type: string
                  detail:
                    type: string
                required:
                  - kind
                  - ref
                  - detail
                additionalProperties: false
            gaps:
              type: array
              items:
                type: object
                properties:
                  kind:
                    enum:
                      - STATE_UNSPECIFIED
                      - ORPHAN_COMMENT
                      - OVERLAY_NO_DISMISS
                      - LINK_ITEM_OUT_OF_RANGE
                      - UNTESTABLE_CRITERION
                      - TOKEN_GAP
                      - REQUIREMENT_NOT_COVERED
                      - LOCALE_OVERFLOW_RISK
                      - COMPLIANCE_ELEMENT_MISSING
                  ref:
                    type: string
                  detail:
                    type: string
                required:
                  - kind
                  - ref
                  - detail
                additionalProperties: false
            readiness:
              enum:
                - ready
                - ready-with-gaps
                - not-ready
            gapsAcceptedBy:
              type: 'null'
            injectionFlags:
              type: array
              items:
                type: object
                properties:
                  ref:
                    type: string
                  note:
                    type: string
                required:
                  - ref
                  - note
                additionalProperties: false
          required:
            - designProjectId
            - prototypeVersionId
            - designFingerprint
            - prdRef
            - tokens
            - screens
            - navigation
            - rawValues
            - acceptanceCriteria
            - uncoveredRequirements
            - untracedElements
            - workItemDrafts
            - blockers
            - gaps
            - readiness
            - gapsAcceptedBy
            - injectionFlags
          additionalProperties: false
          allOf:
            - if:
                properties:
                  readiness:
                    const: ready
              then:
                properties:
                  blockers:
                    maxItems: 0
                  gaps:
                    maxItems: 0
            - if:
                properties:
                  blockers:
                    minItems: 1
              then:
                properties:
                  readiness:
                    const: not-ready
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [VERSION_REQUIRED, DESIGN_PROJECT_NOT_FOUND, PROTOTYPE_VERSION_NOT_FOUND, PRD_VERSION_NOT_FOUND, DUPLICATE_REQUIREMENT_ID, ANNOTATION_NODE_UNKNOWN, ANNOTATION_STATE_NOT_APPLICABLE, EMPTY_DESIGN, INPUT_TOO_LARGE, DEPENDENCY_UNAVAILABLE, INPUT_INVALID, OUTPUT_INVARIANT_VIOLATION]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 设计交接（S076）

> Work Skill · v2 实体编号 S076 · 领域 Product / Design
> 依据 `requirements/work-stack-v2/skills/S076-design-handoff.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

视觉/交互/内容/边界/无障碍五类覆盖面的状态穷举，用 token 不用数值；只产出验收判据，不做像素比对。

## 按冻结原型检查交付

1. 通过授权只读能力读取指定项目的冻结原型版本及对应版本的 PRD。把 `frames[i]` 和 `prototype[i]` 按从 0 开始的索引逐一配对，保留所有屏幕和原顺序。
2. 若某个已规划屏的 `prototype[i]` 为 `null` 或空数组，在 `screens[i]` 保留原框架名、`screenIndex = i`、`nodes = []`，并在 `blockers` 写入 `kind = "SCREEN_NOT_DRAWN"` 和 `ref = "screen:<索引>"`。例如原型中的第一屏引用为 `screen:0`。空页上的需求保留为未覆盖，不能据 PRD 补写设计节点或验收判据。
3. 存在任一 blocker 或未覆盖的 must 需求时，设 `readiness = "not-ready"`。无阻断但有 gaps 时用 `ready-with-gaps`，两者都没有且 must 需求已覆盖时用 `ready`。验收判据只引用冻结原型中已有的节点与其对应需求。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S076-design-handoff.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S076-design-handoff.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：design.read, knowledge.read
- optional：无
- 完整依赖与授权边界见实体文档对应章节。
