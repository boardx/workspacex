---
name: data-validation
version: 1.0.2
capability_id: WX-WORK-S158
metadata:
  work:
    stableId: S158
    domain: "Data"
    riskClass: low
    dependencies:
      required:
        - sandbox.exec
      optional:
        - data.read
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/validate-data/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "unionai-oss/pandera"
        path: "pandera/errors.py"
        commit: "6e23433b4f010fdadc2e11b6229a43afd792abed"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S158
    inputSchema:
      type: object
      properties:
        profile:
          enum:
            - analytical
            - finance-ledger
            - web-analytics
            - metric-monitoring
            - measurement-system
            - clinical-record
            - claims
            - esg-activity
        datasets:
          type: array
          items:
            type: object
            properties:
              datasetId:
                type: string
              fileRef:
                type: object
                properties:
                  fileId:
                    type: string
                  versionId:
                    type: string
                  sheet:
                    type: string
                  jsonPath:
                    type: string
                required:
                  - fileId
                additionalProperties: false
              inlineRows:
                type: array
                items:
                  type: object
                  additionalProperties: {}
                maxItems: 5000
              grain:
                type: string
              primaryKey:
                type: array
                items:
                  type: string
              timeColumn:
                type: string
              timezone:
                type: string
              columns:
                type: array
                items:
                  type: object
                  properties:
                    name:
                      type: string
                    type:
                      enum:
                        - string
                        - integer
                        - decimal
                        - date
                        - datetime
                        - boolean
                    required:
                      type: boolean
                    enum:
                      type: array
                      items:
                        type: string
                    min:
                      type: number
                    max:
                      type: number
                    pattern:
                      type: string
                  required:
                    - name
                    - type
                  additionalProperties: false
            required:
              - datasetId
            additionalProperties: false
            oneOf:
              - required:
                  - fileRef
              - required:
                  - inlineRows
          minItems: 1
          maxItems: 20
        foreignKeys:
          type: array
          items:
            type: object
            properties:
              from:
                type: object
                properties:
                  datasetId:
                    type: string
                  columns:
                    type: array
                    items:
                      type: string
                required:
                  - datasetId
                  - columns
                additionalProperties: false
              to:
                type: object
                properties:
                  datasetId:
                    type: string
                  columns:
                    type: array
                    items:
                      type: string
                required:
                  - datasetId
                  - columns
                additionalProperties: false
              minHitRate:
                type: number
            required:
              - from
              - to
            additionalProperties: false
        joins:
          type: array
          items:
            type: object
            properties:
              left:
                type: string
              right:
                type: string
              'on':
                type: array
                items:
                  type: string
              declaredCardinality:
                enum:
                  - '1:1'
                  - N:1
            required:
              - left
              - right
              - 'on'
              - declaredCardinality
            additionalProperties: false
        derivedFigures:
          type: array
          items:
            type: object
            properties:
              figureId:
                type: string
              claimedValue:
                type: number
              unit:
                type: string
              definition:
                type: object
                properties:
                  numerator:
                    type: string
                  denominator:
                    type: string
                  filters:
                    type: string
                  window:
                    type: object
                    properties:
                      from:
                        type: string
                      to:
                        type: string
                    required:
                      - from
                      - to
                    additionalProperties: false
                required:
                  - numerator
                  - window
                additionalProperties: false
              producedBy:
                type: string
            required:
              - figureId
              - claimedValue
              - unit
              - definition
            additionalProperties: false
        metricContracts:
          type: array
          items:
            type: object
            properties:
              metricId:
                type: string
              definitionRef:
                type: string
            required:
              - metricId
              - definitionRef
            additionalProperties: false
        reconciliationPairs:
          type: array
          items:
            type: object
            properties:
              left:
                type: string
              right:
                type: string
              key:
                type: array
                items:
                  type: string
              amountColumn:
                type: string
              tolerance:
                type: number
            required:
              - left
              - right
              - key
              - amountColumn
              - tolerance
            additionalProperties: false
        tolerance:
          type: object
          properties:
            absolute:
              type: number
            relative:
              type: number
          additionalProperties: false
        severityOverrides:
          type: object
          additionalProperties:
            enum:
              - blocker
              - major
              - minor
        maxFailureSamples:
          type: number
        jurisdiction:
          enum:
            - CN
            - US
            - other
      required:
        - datasets
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        profile:
          enum:
            - analytical
            - finance-ledger
            - web-analytics
            - metric-monitoring
            - measurement-system
            - clinical-record
            - claims
            - esg-activity
        profileSource:
          enum:
            - input
            - digital-human-default
            - fallback
        snapshots:
          type: array
          items:
            type: object
            properties:
              datasetId:
                type: string
              sha256:
                type: string
              rowCount:
                type: number
              columns:
                type: array
                items:
                  type: object
                  properties:
                    name:
                      type: string
                    inferredType:
                      type: string
                    nullRate:
                      type: number
                  required:
                    - name
                    - inferredType
                    - nullRate
                  additionalProperties: false
            required:
              - datasetId
              - sha256
              - rowCount
              - columns
            additionalProperties: false
        rules:
          type: array
          items:
            type: object
            properties:
              ruleId:
                type: string
              layer:
                enum:
                  - schema
                  - relational
                  - derivation
                  - reconciliation
                  - profile
              family:
                enum:
                  - join-explosion
                  - survivorship
                  - partial-period
                  - denominator-shift
                  - average-of-averages
                  - timezone
                  - outcome-defined-segment
              severity:
                enum:
                  - blocker
                  - major
                  - minor
              severitySource:
                enum:
                  - default
                  - override
              status:
                enum:
                  - pass
                  - fail
                  - unverifiable
              unverifiableReason:
                enum:
                  - missing-primary-key
                  - missing-contract
                  - capability-denied
                  - sample-only
              failureCount:
                type: number
              failures:
                type: array
                items:
                  type: object
                  properties:
                    datasetId:
                      type: string
                    rowKey:
                      type: string
                    column:
                      type: string
                    observed:
                      type: string
                    expected:
                      type: string
                  required:
                    - datasetId
                    - rowKey
                    - observed
                    - expected
                  additionalProperties: false
              suggestedRemediation:
                type: object
                properties:
                  action:
                    enum:
                      - dedupe-by-key
                      - exclude-partial-period
                      - remap-account
                      - re-query-at-grain
                      - ask-owner
                  target:
                    type: string
                  rationale:
                    type: string
                required:
                  - action
                  - target
                  - rationale
                additionalProperties: false
            required:
              - ruleId
              - layer
              - severity
              - severitySource
              - status
              - failureCount
              - failures
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    status:
                      const: fail
                then:
                  properties:
                    failureCount:
                      minimum: 1
                    failures:
                      minItems: 1
              - if:
                  properties:
                    status:
                      const: pass
                then:
                  properties:
                    failureCount:
                      const: 0
        recomputations:
          type: array
          items:
            type: object
            properties:
              figureId:
                type: string
              claimedValue:
                type: number
              recomputedValue:
                type:
                  - number
                  - 'null'
              delta:
                type:
                  - number
                  - 'null'
              withinTolerance:
                type:
                  - boolean
                  - 'null'
              codeSha256:
                type: string
            required:
              - figureId
              - claimedValue
              - recomputedValue
              - delta
              - withinTolerance
              - codeSha256
            additionalProperties: false
        reconciliations:
          type: array
          items:
            type: object
            properties:
              pairId:
                type: string
              leftTotal:
                type: string
              onlyLeft:
                type: object
                properties:
                  count:
                    type: number
                  amount:
                    type: string
                required:
                  - count
                  - amount
                additionalProperties: false
              onlyRight:
                type: object
                properties:
                  count:
                    type: number
                  amount:
                    type: string
                required:
                  - count
                  - amount
                additionalProperties: false
              mismatched:
                type: object
                properties:
                  count:
                    type: number
                  amount:
                    type: string
                required:
                  - count
                  - amount
                additionalProperties: false
              rightTotal:
                type: string
              bridgeBalanced:
                type: boolean
            required:
              - pairId
              - leftTotal
              - onlyLeft
              - onlyRight
              - mismatched
              - rightTotal
              - bridgeBalanced
            additionalProperties: false
        gate:
          enum:
            - pass
            - pass-with-caveats
            - block
        requiredCaveats:
          type: array
          items:
            type: object
            properties:
              ruleId:
                type: string
              text:
                type: string
            required:
              - ruleId
              - text
            additionalProperties: false
        blockingRuleIds:
          type: array
          items:
            type: string
        ruleSetDigest:
          type: string
          pattern: ^[0-9a-f]{64}$
      required:
        - profile
        - profileSource
        - snapshots
        - rules
        - recomputations
        - reconciliations
        - gate
        - requiredCaveats
        - blockingRuleIds
        - ruleSetDigest
      additionalProperties: false
      allOf:
        - if:
            properties:
              gate:
                const: block
          then:
            properties:
              rules:
                contains:
                  properties:
                    severity:
                      const: blocker
                    status:
                      enum:
                        - fail
                        - unverifiable
              blockingRuleIds:
                minItems: 1
          else:
            properties:
              rules:
                not:
                  contains:
                    properties:
                      severity:
                        const: blocker
                      status:
                        enum:
                          - fail
                          - unverifiable
              blockingRuleIds:
                maxItems: 0
        - if:
            properties:
              gate:
                const: pass-with-caveats
          then:
            properties:
              requiredCaveats:
                minItems: 1
---

# 数据校验（S158）

> Work Skill · v2 实体编号 S158 · 领域 Data
> 依据 `requirements/work-stack-v2/skills/S158-data-validation.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个具体问题：「这份数据集（及基于它算出的数）能不能被下一阶段当作事实使用？不能的话，具体坏在哪几行、哪条规则、影响哪个数？」

## 先检查声明主键，再判定闸门

1. 对每个数据集都输出 `pk.unique:<datasetId>` 规则。若 `primaryKey` 缺失或为空，填写 `status = "unverifiable"`、`unverifiableReason = "missing-primary-key"`、`failureCount = 0` 和 `failures = []`。样本出现重复行也不能用来推定主键。可以要求数据负责人确认候选键。
2. 按规则 ID 应用 `severityOverrides` 并记录 `severitySource`。严重度为 `blocker` 且状态为 `fail` 或 `unverifiable` 的规则，都列入 `blockingRuleIds`，且 `gate = "block"`。没有阻断、但有失败或不可核验的 `major` 规则时，返回 `pass-with-caveats` 并列出对应规则。其余情况返回 `pass`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S158-data-validation.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S158-data-validation.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`data/skills/validate-data/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `unionai-oss/pandera`（`pandera/errors.py`，commit `6e23433b4f01…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S158 的行；本文件不复述矩阵。
