---
name: executive-briefing
version: 1.0.4
capability_id: WX-WORK-S020
metadata:
  work:
    stableId: S020
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional:
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/stakeholder-update/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "Refound AI / lenny-skills"
        path: "skills/executive-communication/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S020
    inputSchema:
      type: object
      properties:
        mode:
          type: string
          enum:
            - workflow-stage
            - direct-chat
        sourceReportRefs:
          type: array
          items:
            type: object
            properties:
              kind:
                type: string
                enum:
                  - s171-report
                  - s010-risks
                  - s007-status
                  - s085-variance
              ref:
                type: string
            required:
              - kind
              - ref
            additionalProperties: false
          default: []
        items:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    type: string
                    const: audited-claim
                  claimId:
                    type: string
                  text:
                    type: string
                    maxLength: 400
                  allowedAssertion:
                    type: string
                    enum:
                      - state
                      - likely
                      - preliminary
                      - hypothesis-only
                      - omit
                  independentSupportCount:
                    type: integer
                    minimum: 0
                  supportClusterIds:
                    type: array
                    items:
                      type: string
                  overclaimAllowed:
                    type: string
                    enum:
                      - state
                      - likely
                      - preliminary
                      - hypothesis-only
                      - omit
                  partialSupportedVersion:
                    type: string
                  sensitivity:
                    type: string
                    enum:
                      - normal
                      - internal-only
                    default: normal
                required:
                  - kind
                  - claimId
                  - text
                  - allowedAssertion
                  - independentSupportCount
                  - supportClusterIds
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: metric
                  metricId:
                    type: string
                  label:
                    type: string
                    maxLength: 80
                  value:
                    type: string
                  unit:
                    type: string
                  period:
                    type: string
                  basis:
                    type: string
                    enum:
                      - system-of-record
                      - reconciled
                      - estimate
                      - forecast
                  definitionRef:
                    type: string
                  comparison:
                    type: object
                    properties:
                      against:
                        type: string
                        enum:
                          - prior-period
                          - budget
                          - target
                          - prior-year
                      value:
                        type: string
                      delta:
                        type: string
                    required:
                      - against
                      - value
                      - delta
                    additionalProperties: false
                  sourceRef:
                    type: string
                  sensitivity:
                    type: string
                    enum:
                      - normal
                      - internal-only
                      - insider
                    default: normal
                required:
                  - kind
                  - metricId
                  - label
                  - value
                  - unit
                  - period
                  - basis
                  - sourceRef
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: status-item
                  itemId:
                    type: string
                  text:
                    type: string
                    maxLength: 300
                  effectiveStatus:
                    type: string
                    enum:
                      - green
                      - yellow
                      - red
                      - unknown
                      - needs-human-judgment
                  ruleId:
                    type: string
                    minLength: 1
                  overrideReason:
                    type: string
                  evidenceRefIds:
                    type: array
                    items:
                      type: string
                    default: []
                required:
                  - kind
                  - itemId
                  - text
                  - effectiveStatus
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: risk
                  riskId:
                    type: string
                  claimId:
                    type:
                      - string
                      - 'null'
                  description:
                    type: string
                    maxLength: 240
                  likelihood:
                    type: string
                    enum:
                      - low
                      - medium
                      - high
                  severity:
                    type: string
                    enum:
                      - low
                      - medium
                      - high
                  whatWouldChangeIt:
                    type: string
                    maxLength: 200
                required:
                  - kind
                  - riskId
                  - claimId
                  - description
                  - likelihood
                  - severity
                  - whatWouldChangeIt
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    type: string
                    const: unknown
                  itemId:
                    type: string
                  why:
                    type: string
                    enum:
                      - no_source
                      - access_denied
                      - retrieval_unavailable
                      - conflicting
                      - out_of_window
                      - hypothesis_only
                required:
                  - kind
                  - itemId
                  - why
                additionalProperties: false
          minItems: 1
          maxItems: 120
        conflicts:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
                minLength: 1
              claimIds:
                type: array
                items:
                  type: string
                  minLength: 1
                minItems: 2
              sourceIds:
                type: array
                items:
                  type: string
                  minLength: 1
                minItems: 2
              severity:
                type: string
                enum:
                  - moderate
                  - severe
              status:
                type: string
                enum:
                  - open
                  - resolved
              resolution:
                anyOf:
                  - type: string
                    minLength: 1
                    maxLength: 2000
                  - type: 'null'
              resolutionAction:
                anyOf:
                  - type: string
                    enum:
                      - retain_uncertainty
                      - prefer_source
                  - type: 'null'
              resolvedSourceId:
                anyOf:
                  - type: string
                    minLength: 1
                  - type: 'null'
            required:
              - id
              - claimIds
              - sourceIds
              - severity
              - status
              - resolution
            additionalProperties: false
          default: []
        conflictSides:
          type: array
          items:
            type: object
            properties:
              conflictId:
                type: string
              claimId:
                type: string
              sourceId:
                type: string
              sourceVersion:
                anyOf:
                  - type: string
                    maxLength: 40
                  - type: 'null'
              asOf:
                anyOf:
                  - type: string
                    maxLength: 40
                  - type: 'null'
            required:
              - conflictId
              - claimId
              - sourceId
              - sourceVersion
              - asOf
            additionalProperties: false
          default: []
        requiredCaveats:
          type: array
          items:
            type: string
          default: []
        question:
          type: string
          maxLength: 1200
        decisionContext:
          type: string
          maxLength: 600
        priorExpectation:
          type: string
          maxLength: 300
        audience:
          type: object
          properties:
            tier:
              type: string
              enum:
                - self
                - team
                - exec
                - board
                - regulator
                - external_partner
            readerRole:
              type: string
              maxLength: 80
            locale:
              type: string
              enum:
                - zh-CN
                - en-US
            jurisdiction:
              type: string
              enum:
                - CN
                - US
                - multi
              default: multi
          required:
            - tier
            - locale
          additionalProperties: false
        lengthBudget:
          type: object
          properties:
            bodyMax:
              type: integer
              exclusiveMinimum: 0
            bodyUnit:
              type: string
              enum:
                - cjk-chars
                - words
            blufMaxChars:
              type: integer
              maximum: 320
          required:
            - bodyMax
            - bodyUnit
            - blufMaxChars
          additionalProperties: false
        requireIndependentSupport:
          type: boolean
        legalHold:
          type: object
          properties:
            matterId:
              type: string
          required:
            - matterId
          additionalProperties: false
      required:
        - mode
        - items
        - question
        - audience
        - lengthBudget
        - requireIndependentSupport
      additionalProperties: false
    outputSchema:
      anyOf:
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            draftKind:
              type: string
              const: brief
            blufKind:
              type: string
              enum:
                - decision-relevant
                - situational
            bluf:
              type: object
              properties:
                text:
                  type: string
                refIds:
                  type: array
                  items:
                    type: string
                  minItems: 1
                refKind:
                  type: string
                  enum:
                    - audited-claim
                    - metric
                    - status-item
                assertion:
                  type: string
                  enum:
                    - state
                    - likely
                supportClusterIds:
                  type: array
                  items:
                    type: string
              required:
                - text
                - refIds
                - refKind
                - assertion
                - supportClusterIds
              additionalProperties: false
            keyPoints:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                    maxLength: 240
                  refId:
                    type: string
                  refKind:
                    type: string
                    enum:
                      - audited-claim
                      - metric
                      - status-item
                  assertion:
                    type: string
                    enum:
                      - state
                      - likely
                      - preliminary
                  comparisonShown:
                    type: boolean
                  usedPartialVersion:
                    type: boolean
                required:
                  - text
                  - refId
                  - refKind
                  - assertion
                  - comparisonShown
                  - usedPartialVersion
                additionalProperties: false
                if:
                  properties:
                    refKind:
                      const: metric
                then:
                  properties:
                    comparisonShown:
                      const: true
              minItems: 3
              maxItems: 5
            readerQuestion:
              type: string
              maxLength: 200
            conflicts:
              type: array
              items:
                type: object
                properties:
                  conflict:
                    type: object
                    properties:
                      id:
                        type: string
                        minLength: 1
                      claimIds:
                        type: array
                        items:
                          type: string
                          minLength: 1
                        minItems: 2
                      sourceIds:
                        type: array
                        items:
                          type: string
                          minLength: 1
                        minItems: 2
                      severity:
                        type: string
                        enum:
                          - moderate
                          - severe
                      status:
                        type: string
                        enum:
                          - open
                          - resolved
                      resolution:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 2000
                          - type: 'null'
                      resolutionAction:
                        anyOf:
                          - type: string
                            enum:
                              - retain_uncertainty
                              - prefer_source
                          - type: 'null'
                      resolvedSourceId:
                        anyOf:
                          - type: string
                            minLength: 1
                          - type: 'null'
                    required:
                      - id
                      - claimIds
                      - sourceIds
                      - severity
                      - status
                      - resolution
                    additionalProperties: false
                  sides:
                    type: array
                    items:
                      type: object
                      properties:
                        claimId:
                          type: string
                        sourceId:
                          type: string
                        sourceVersion:
                          type:
                            - string
                            - 'null'
                        asOf:
                          type:
                            - string
                            - 'null'
                      required:
                        - claimId
                        - sourceId
                        - sourceVersion
                        - asOf
                      additionalProperties: false
                    minItems: 2
                  displayText:
                    type: string
                    maxLength: 240
                required:
                  - conflict
                  - sides
                  - displayText
                additionalProperties: false
            caveats:
              type: array
              items:
                type: string
            unknowns:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  why:
                    type: string
                  displayText:
                    type: string
                required:
                  - itemId
                  - why
                  - displayText
                additionalProperties: false
            risks:
              type: array
              items:
                type: object
                properties:
                  riskId:
                    type: string
                  text:
                    type: string
                    maxLength: 240
                required:
                  - riskId
                  - text
                additionalProperties: false
              maxItems: 5
            notDecided:
              type: string
              minLength: 1
              maxLength: 200
            omittedForAudience:
              type: array
              items:
                type: object
                properties:
                  refId:
                    type: string
                  reason:
                    type: string
                    enum:
                      - internal-only
                      - insider
                      - below-regulator-threshold
                required:
                  - refId
                  - reason
                additionalProperties: false
            distributionFlags:
              type: array
              items:
                type: string
                enum:
                  - contains-insider
                  - privileged-draft
                  - contains-estimates
            sentenceMap:
              type: array
              items:
                type: object
                properties:
                  sentenceIndex:
                    type: integer
                  section:
                    type: string
                  refIds:
                    type: array
                    items:
                      type: string
                required:
                  - sentenceIndex
                  - section
                  - refIds
                additionalProperties: false
            stats:
              type: object
              properties:
                bodyLength:
                  type: integer
                bodyUnit:
                  type: string
                  enum:
                    - cjk-chars
                    - words
                blufChars:
                  type: integer
                itemsIn:
                  type: integer
                itemsUsed:
                  type: integer
              required:
                - bodyLength
                - bodyUnit
                - blufChars
                - itemsIn
                - itemsUsed
              additionalProperties: false
          required:
            - ok
            - draftKind
            - blufKind
            - bluf
            - keyPoints
            - readerQuestion
            - conflicts
            - caveats
            - unknowns
            - risks
            - notDecided
            - omittedForAudience
            - distributionFlags
            - sentenceMap
            - stats
          additionalProperties: false
        - type: object
          properties:
            ok:
              type: boolean
              const: true
            draftKind:
              type: string
              const: preliminary-draft
            bluf:
              type: 'null'
            provisionalLead:
              type: object
              properties:
                text:
                  type: string
                  maxLength: 320
                refId:
                  type: string
                assertion:
                  type: string
                  const: preliminary
              required:
                - text
                - refId
                - assertion
              additionalProperties: false
            draftNotice:
              type: string
              minLength: 1
            keyPoints:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                    maxLength: 240
                  refId:
                    type: string
                  refKind:
                    type: string
                    enum:
                      - audited-claim
                      - metric
                      - status-item
                  assertion:
                    type: string
                    const: preliminary
                  comparisonShown:
                    type: boolean
                  usedPartialVersion:
                    type: boolean
                required:
                  - text
                  - refId
                  - refKind
                  - assertion
                  - comparisonShown
                  - usedPartialVersion
                additionalProperties: false
                if:
                  properties:
                    refKind:
                      const: metric
                then:
                  properties:
                    comparisonShown:
                      const: true
              minItems: 1
              maxItems: 5
            readerQuestion:
              type: string
              maxLength: 200
            conflicts:
              type: array
              items:
                type: object
                properties:
                  conflict:
                    type: object
                    properties:
                      id:
                        type: string
                        minLength: 1
                      claimIds:
                        type: array
                        items:
                          type: string
                          minLength: 1
                        minItems: 2
                      sourceIds:
                        type: array
                        items:
                          type: string
                          minLength: 1
                        minItems: 2
                      severity:
                        type: string
                        enum:
                          - moderate
                          - severe
                      status:
                        type: string
                        enum:
                          - open
                          - resolved
                      resolution:
                        anyOf:
                          - type: string
                            minLength: 1
                            maxLength: 2000
                          - type: 'null'
                      resolutionAction:
                        anyOf:
                          - type: string
                            enum:
                              - retain_uncertainty
                              - prefer_source
                          - type: 'null'
                      resolvedSourceId:
                        anyOf:
                          - type: string
                            minLength: 1
                          - type: 'null'
                    required:
                      - id
                      - claimIds
                      - sourceIds
                      - severity
                      - status
                      - resolution
                    additionalProperties: false
                  sides:
                    type: array
                    items:
                      type: object
                      properties:
                        claimId:
                          type: string
                        sourceId:
                          type: string
                        sourceVersion:
                          type:
                            - string
                            - 'null'
                        asOf:
                          type:
                            - string
                            - 'null'
                      required:
                        - claimId
                        - sourceId
                        - sourceVersion
                        - asOf
                      additionalProperties: false
                    minItems: 2
                  displayText:
                    type: string
                    maxLength: 240
                required:
                  - conflict
                  - sides
                  - displayText
                additionalProperties: false
            caveats:
              type: array
              items:
                type: string
            unknowns:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  why:
                    type: string
                  displayText:
                    type: string
                required:
                  - itemId
                  - why
                  - displayText
                additionalProperties: false
            risks:
              type: array
              items:
                type: object
                properties:
                  riskId:
                    type: string
                  text:
                    type: string
                    maxLength: 240
                required:
                  - riskId
                  - text
                additionalProperties: false
              maxItems: 5
            notDecided:
              type: string
              minLength: 1
              maxLength: 200
            omittedForAudience:
              type: array
              items:
                type: object
                properties:
                  refId:
                    type: string
                  reason:
                    type: string
                    enum:
                      - internal-only
                      - insider
                      - below-regulator-threshold
                required:
                  - refId
                  - reason
                additionalProperties: false
            distributionFlags:
              type: array
              items:
                type: string
                enum:
                  - contains-insider
                  - privileged-draft
                  - contains-estimates
            sentenceMap:
              type: array
              items:
                type: object
                properties:
                  sentenceIndex:
                    type: integer
                  section:
                    type: string
                  refIds:
                    type: array
                    items:
                      type: string
                required:
                  - sentenceIndex
                  - section
                  - refIds
                additionalProperties: false
            stats:
              type: object
              properties:
                bodyLength:
                  type: integer
                bodyUnit:
                  type: string
                  enum:
                    - cjk-chars
                    - words
                blufChars:
                  type: integer
                itemsIn:
                  type: integer
                itemsUsed:
                  type: integer
              required:
                - bodyLength
                - bodyUnit
                - blufChars
                - itemsIn
                - itemsUsed
              additionalProperties: false
          required:
            - ok
            - draftKind
            - bluf
            - provisionalLead
            - draftNotice
            - keyPoints
            - readerQuestion
            - conflicts
            - caveats
            - unknowns
            - risks
            - notDecided
            - omittedForAudience
            - distributionFlags
            - sentenceMap
            - stats
          additionalProperties: false
        - type: object
          properties:
            ok:
              const: false
            error:
              type: object
              properties:
                code:
                  enum:
                    - S020_INPUT_INVALID
                    - S020_SOURCE_REPORT_FORBIDDEN
                    - S020_ITEMS_MISMATCH_REPORT
                    - S020_BLUF_UNSUPPORTED
                    - S020_INSUFFICIENT_POINTS
                    - S020_BUDGET_UNSATISFIABLE
                    - S020_DEPENDENCY_UNAVAILABLE
                    - S020_INVARIANT_VIOLATION
                retryable:
                  type: boolean
                detail:
                  type: string
              required:
                - code
                - retryable
                - detail
              additionalProperties: false
          required:
            - ok
            - error
          additionalProperties: false
---

# 高管简报（S020）

> Work Skill · v2 实体编号 S020 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S020-executive-briefing.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

S020 只做一件事：把已经判定过可说到什么程度的材料（S171 审过的主张、S010 的风险注、S007 的状态项、S085 等给出的指标值及 S162 的指标判定）压成一份面向具体读者的简报正文——结论先行（BLUF）、3–5 个要点、冲突、限定语、未知项、风险、以及「本简报不替你做的决定」。

## 简报定稿检查

每个输入 `kind: unknown` 在 `unknowns` 有且仅有一条对应记录。保留原始 `itemId` 和 `why`，只在 `displayText` 撰写适合读者的说明。领句、要点和其他需归因的句子都使用实际可见来源的原始引用 ID。引用与该句的内容和类型要相符。

正文措辞全部定稿后再生成 `sentenceMap`。逐句列出领句、要点、冲突、风险、未知项、限定语、未做决定及预览提示中适用的句子。换行、中文句末标点、英文问号或叹号及句点后的新句构成句界；同一条目有两句就登记两条。每条的 `section` 要与实际字段一致，`sentenceIndex` 从 0 连续编号。除 `notDecided` 外，每条应有可核对的引用。避免为减少映射数量而合并不同来源的主张。

`stats` 以最终正文各显示段落为准，包含领句、要点、冲突、风险、未知项、限定语、未做决定及适用的预览提示。`cjk-chars` 只统计汉字；英文词数按空白分隔。`blufChars` 数实际领句的 Unicode 字符，包括标点。正文超过预算时先压缩，再重计长度和重建句子映射。

读者问题 `readerQuestion` 是元数据，不进入正文长度或句子映射。限定语需要实际来源引用。`risks` 仅投影已核验的输入 `kind: risk` 条目，逐字沿用其 `riskId`；没有此类条目时必须返回空数组。证据不足的限定语可放在 caveats，不生成新的风险编号。

含对照的指标要点必须逐字包含本期值、对照值和差异值三个已核验字符串，保留正负号、千分位及小数位。可写「差异 <delta>」，不要用「低」「减少」替换差异字符串中的负号。

具备只读计算权限时，把最终简报 JSON 和输入的 `lengthBudget.bodyUnit` 作为 `{draft, bodyUnit}`，从标准输入交给随包提供的 `node scripts/measure-brief.mjs`。使用返回的 `bodyLength`、`blufChars`、`countsBySection` 核对 stats 与每一节的映射条数。正文有改动时重新度量。不要把正文或引用插入可执行命令，脚本只处理读入数据。无法可靠重算时返回 `S020_INVARIANT_VIOLATION`，不填推测的统计值。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S020-executive-briefing.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S020-executive-briefing.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read
- optional：sandbox.exec（用于只读度量正文）
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`product-management/skills/stakeholder-update/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）
- `Refound AI / lenny-skills`（`skills/executive-communication/SKILL.md`，commit `13598cc54e09…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S020 的行；本文件不复述矩阵。
