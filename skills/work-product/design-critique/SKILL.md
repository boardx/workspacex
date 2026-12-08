---
name: design-critique
version: 1.0.3
capability_id: WX-WORK-S075
metadata:
  work:
    stableId: S075
    domain: "Product & Design"
    riskClass: low
    dependencies:
      required: []
      optional:
        - design.read
        - knowledge.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "design/skills/design-critique/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/web-design-reviewer/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S075
    inputSchema:
      type: object
      properties:
        artifact:
          oneOf:
            - type: object
              properties:
                kind:
                  const: wx-prototype
                projectId:
                  type: string
                versionId:
                  type: string
                frameIndex:
                  type: integer
                  minimum: 0
              additionalProperties: false
              required:
                - kind
                - projectId
                - versionId
                - frameIndex
            - type: object
              properties:
                kind:
                  const: image
                assetVersionId:
                  type: string
                viewportCssPx:
                  type: object
                  properties:
                    w:
                      type: number
                    h:
                      type: number
                  additionalProperties: false
                  required:
                    - w
                    - h
              additionalProperties: false
              required:
                - kind
                - assetVersionId
            - type: object
              properties:
                kind:
                  const: description
                text:
                  type: string
                  maxLength: 8000
              additionalProperties: false
              required:
                - kind
                - text
            - type: object
              properties:
                kind:
                  const: figma-url
                url:
                  type: string
              additionalProperties: false
              required:
                - kind
                - url
        stage:
          enum:
            - exploration
            - refinement
            - final
        context:
          type: object
          properties:
            primaryTask:
              type: string
            audience:
              type: string
            platform:
              enum:
                - web-desktop
                - web-mobile
                - native-ios
                - native-android
            prdRef:
              type: object
              properties:
                docId:
                  type: string
                acceptanceCriteriaIds:
                  type: array
                  items:
                    type: string
              additionalProperties: false
              required:
                - docId
            personaRef:
              type: object
              properties:
                docId:
                  type: string
                journeyStage:
                  type: string
              additionalProperties: false
              required:
                - docId
          additionalProperties: false
        focus:
          type: array
          items:
            enum:
              - usability
              - hierarchy
              - consistency
              - accessibility
              - content
        critiqueLens:
          enum:
            - product-fit
            - human-centered
            - neutral
        locale:
          enum:
            - zh-CN
            - en-US
        jurisdiction:
          enum:
            - CN
            - US
            - both
        maxFindings:
          type: integer
          minimum: 1
          maximum: 25
      additionalProperties: false
      required:
        - artifact
        - context
        - locale
    outputSchema:
      definitions:
        anchor:
          oneOf:
            - type: object
              properties:
                type:
                  const: node
                nodeId:
                  type: string
                frameIndex:
                  type: integer
                  minimum: 0
              additionalProperties: false
              required:
                - type
                - nodeId
                - frameIndex
            - type: object
              properties:
                type:
                  const: bbox
                x:
                  type: number
                  minimum: 0
                  maximum: 1
                y:
                  type: number
                  minimum: 0
                  maximum: 1
                w:
                  type: number
                  minimum: 0
                  maximum: 1
                h:
                  type: number
                  minimum: 0
                  maximum: 1
              additionalProperties: false
              required:
                - type
                - x
                - y
                - w
                - h
            - type: object
              properties:
                type:
                  const: span
                quotedSpan:
                  type: string
              additionalProperties: false
              required:
                - type
                - quotedSpan
        finding:
          type: object
          properties:
            findingId:
              type: string
            dimension:
              enum:
                - usability
                - hierarchy
                - consistency
                - accessibility
                - content
            anchor:
              $ref: '#/definitions/anchor'
            heuristicRef:
              type: string
            issue:
              type: string
            impact:
              type: string
            severity:
              enum:
                - 0
                - 1
                - 2
                - 3
                - 4
            evidenceKind:
              enum:
                - measured
                - observed
                - inferred
            measurement:
              type: object
              properties:
                metric:
                  type: string
                value:
                  type: number
                threshold:
                  type: number
                unit:
                  type: string
              additionalProperties: false
              required:
                - metric
                - value
                - threshold
                - unit
            suggestion:
              type: string
            preserves:
              type: array
              items:
                type: string
            outOfFocus:
              type: boolean
          additionalProperties: false
          required:
            - findingId
            - dimension
            - anchor
            - heuristicRef
            - issue
            - impact
            - severity
            - evidenceKind
          if:
            properties:
              evidenceKind:
                const: measured
          then:
            required:
              - measurement
          else:
            not:
              required:
                - measurement
      anyOf:
        - type: object
          properties:
            schemaVersion:
              const: S075/1
            snapshot:
              type: object
              properties:
                kind:
                  type: string
                ref:
                  type: string
                resolvedAt:
                  type: string
              additionalProperties: false
              required:
                - kind
                - ref
                - resolvedAt
            stage:
              enum:
                - exploration
                - refinement
                - final
            taskUnstated:
              type: boolean
            firstImpression:
              type: object
              properties:
                topSalient:
                  type: array
                  items:
                    type: object
                    properties:
                      anchor:
                        $ref: '#/definitions/anchor'
                      rank:
                        enum:
                          - 1
                          - 2
                          - 3
                    additionalProperties: false
                    required:
                      - anchor
                      - rank
                primaryCtaRank:
                  type:
                    - number
                    - 'null'
                method:
                  enum:
                    - computed
                    - inferred
              additionalProperties: false
              required:
                - topSalient
                - primaryCtaRank
                - method
            findings:
              type: array
              items:
                $ref: '#/definitions/finding'
            deferred:
              type: array
              items:
                $ref: '#/definitions/finding'
            strengths:
              type: array
              items:
                type: object
                properties:
                  anchor:
                    $ref: '#/definitions/anchor'
                  what:
                    type: string
                  heuristicRef:
                    type: string
                additionalProperties: false
                required:
                  - anchor
                  - what
              minItems: 1
            structuralSignals:
              type: array
              items:
                type: object
                properties:
                  metric:
                    type: string
                  score:
                    type: number
                  hint:
                    type: string
                additionalProperties: false
                required:
                  - metric
                  - score
                  - hint
            unmeasured:
              type: array
              items:
                type: object
                properties:
                  check:
                    enum:
                      - contrast
                      - target-size
                      - alt-text
                      - responsive
                  reason:
                    type: string
                additionalProperties: false
                required:
                  - check
                  - reason
            hypothesesForResearch:
              type: array
              items:
                type: object
                properties:
                  statement:
                    type: string
                  suggestedMethod:
                    enum:
                      - usability-test
                      - interview
                      - analytics
                additionalProperties: false
                required:
                  - statement
                  - suggestedMethod
          additionalProperties: false
          required:
            - schemaVersion
            - snapshot
            - stage
            - taskUnstated
            - firstImpression
            - findings
            - deferred
            - strengths
            - unmeasured
            - hypothesesForResearch
          if:
            properties:
              snapshot:
                properties:
                  kind:
                    const: image
          then:
            properties:
              findings:
                items:
                  not:
                    allOf:
                      - properties:
                          evidenceKind:
                            const: measured
                      - properties:
                          heuristicRef:
                            pattern: ^WCAG-1\.4\.(?:3|11)(?:$|[^0-9])
              deferred:
                items:
                  not:
                    allOf:
                      - properties:
                          evidenceKind:
                            const: measured
                      - properties:
                          heuristicRef:
                            pattern: ^WCAG-1\.4\.(?:3|11)(?:$|[^0-9])
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, STAGE_REQUIRED, ARTIFACT_NOT_FOUND, ARTIFACT_FORBIDDEN, VERSION_PROJECT_MISMATCH, UNSUPPORTED_ARTIFACT, DESCRIPTION_TOO_THIN, ANCHOR_UNRESOLVED]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 设计评审（S075）

> Work Skill · v2 实体编号 S075 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S075-design-critique.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

第一印象/可用性/视觉层级/一致性/无障碍五维度，0–4 档严重度，问题需定位到具体位置；不做浏览器截图（服务端没有浏览器）。

对 `wx-prototype` 只读打开输入指定的项目、版本和画框，核对归属后将 `snapshot.ref` 写为 `projectId@versionId#frameIndex`。问题锚点引用该画框里的真实节点 ID。位置、字号和颜色齐全时，用测量结果排序首眼显著项，并把 `firstImpression.method` 标为 `computed`；只能使用显著性提示时标为 `inferred`。

文字对比度以解析后的前景色和背景色计算。低于正常文字 4.5 或大文字 3 的阈值时，记录 `WCAG-1.4.3`，保留测得的比值和阈值。最终评审中主操作文字低于阈值时，问题严重度为 4。缺少精确颜色时把该检查列入 `unmeasured`，不要估造比值。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S075-design-critique.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S075-design-critique.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：design.read, knowledge.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
