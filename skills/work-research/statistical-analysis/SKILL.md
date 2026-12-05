---
name: statistical-analysis
version: 1.0.2
capability_id: WX-WORK-S161
metadata:
  work:
    stableId: S161
    domain: "Data"
    riskClass: low
    dependencies:
      required:
        - data.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/statistical-analysis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/statistical-analysis/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S161
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - experiment
            - confirmatory
            - exploratory-followup
            - ad-hoc
        domainProfile:
          enum:
            - general
            - quality
            - risk
            - clinical
            - timeseries
        dataset:
          anyOf:
            - type: object
              properties:
                fileRef:
                  type: object
                  properties:
                    fileId:
                      type: string
                    versionId:
                      type: string
                  required:
                    - fileId
                    - versionId
                  additionalProperties: false
              required:
                - fileRef
              additionalProperties: false
            - type: object
              properties:
                inlineRows:
                  type: array
                  items:
                    type: object
                    additionalProperties:
                      type:
                        - string
                        - number
                        - 'null'
                  maxItems: 5000
              required:
                - inlineRows
              additionalProperties: false
        validationRef:
          type: object
          properties:
            reportId:
              type: string
            ruleSetDigest:
              type: string
          required:
            - reportId
            - ruleSetDigest
          additionalProperties: false
        upstreamExploration:
          type: object
          properties:
            searchSpace:
              type: object
              properties:
                slicesExamined:
                  type: number
                metricsExamined:
                  type: number
                timeWindowsExamined:
                  type: number
              required:
                - slicesExamined
                - metricsExamined
                - timeWindowsExamined
              additionalProperties: false
            hypotheses:
              type: array
              items:
                type: string
          required:
            - searchSpace
            - hypotheses
          additionalProperties: false
        hypotheses:
          type: array
          items:
            type: object
            properties:
              hypothesisId:
                type: string
              origin:
                enum:
                  - preregistered
                  - exploratory
                  - ad-hoc
              estimand:
                enum:
                  - diff-mean
                  - diff-proportion
                  - ratio-metric
                  - slope
                  - proportion-vs-limit
                  - median-shift
                  - association
              metric:
                type: object
                properties:
                  column:
                    type: string
                  numerator:
                    type: string
                  denominator:
                    type: string
                  unit:
                    type: string
                required:
                  - column
                  - unit
                additionalProperties: false
              groupColumn:
                type: string
              groups:
                anyOf:
                  - type: array
                    items:
                      - type: string
                      - type: string
                    minItems: 2
                    maxItems: 2
                  - type: array
                    items:
                      type: string
              analysisUnit:
                type: string
              randomizationUnit:
                type: string
              direction:
                enum:
                  - two-sided
                  - greater
                  - less
              alpha:
                type: number
                exclusiveMinimum: 0
                maximum: 0.1
              practicalThreshold:
                type: number
                minimum: 0
              family:
                type: string
              specLimit:
                type: number
            required:
              - hypothesisId
              - origin
              - estimand
              - metric
              - analysisUnit
              - direction
              - alpha
              - practicalThreshold
              - family
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    estimand:
                      const: ratio-metric
                then:
                  properties:
                    metric:
                      required:
                        - numerator
                        - denominator
              - if:
                  properties:
                    estimand:
                      const: proportion-vs-limit
                then:
                  required:
                    - specLimit
          maxItems: 50
        experimentDesign:
          type: object
          properties:
            preregistrationDigest:
              type: string
            allocation:
              type: object
              additionalProperties:
                type: number
            primaryMetricId:
              type: string
            guardrailMetricIds:
              type: array
              items:
                type: string
          required:
            - preregistrationDigest
            - allocation
            - primaryMetricId
            - guardrailMetricIds
          additionalProperties: false
        processInControl:
          type: object
          properties:
            source:
              type: string
            reportId:
              type: string
            inControl:
              type: boolean
          required:
            - source
            - reportId
            - inControl
          additionalProperties: false
        jurisdiction:
          enum:
            - CN
            - US
            - other
        seed:
          type: number
      required:
        - mode
        - dataset
        - hypotheses
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: experiment
          then:
            required:
              - experimentDesign
          else:
            not:
              required:
                - experimentDesign
        - if:
            properties:
              mode:
                not:
                  const: ad-hoc
          then:
            required:
              - validationRef
        - if:
            properties:
              hypotheses:
                contains:
                  properties:
                    origin:
                      const: exploratory
          then:
            required:
              - upstreamExploration
    outputSchema:
      type: object
      properties:
        reportId:
          type: string
        mode:
          enum:
            - experiment
            - confirmatory
            - exploratory-followup
            - ad-hoc
        domainProfile:
          enum:
            - general
            - quality
            - risk
            - clinical
            - timeseries
        inputSnapshotSha256:
          type: string
        specDigest:
          type: string
        seed:
          type: number
        runtime:
          type: object
          properties:
            python:
              type: string
            numpy:
              type: string
            pandas:
              type: string
            scipy:
              type:
                - string
                - 'null'
            statsmodels:
              type:
                - string
                - 'null'
          required:
            - python
            - numpy
            - pandas
            - scipy
            - statsmodels
          additionalProperties: false
        srm:
          type: object
          properties:
            chiSquare:
              type: number
            pValue:
              type: number
            detected:
              type: boolean
            observed:
              type: object
              additionalProperties:
                type: number
            expected:
              type: object
              additionalProperties:
                type: number
          required:
            - chiSquare
            - pValue
            - detected
            - observed
            - expected
          additionalProperties: false
        results:
          type: array
          items:
            type: object
            properties:
              hypothesisId:
                type: string
              method:
                enum:
                  - welch-t
                  - two-proportion-z
                  - fisher-exact
                  - delta-method
                  - bootstrap-mean
                  - mann-whitney
                  - welch-anova
                  - chi-square
                  - ols-newey-west
                  - clopper-pearson
                  - not-run
              n:
                type: object
                additionalProperties:
                  type: number
              estimate:
                type:
                  - number
                  - 'null'
              ciLow:
                type:
                  - number
                  - 'null'
              ciHigh:
                type:
                  - number
                  - 'null'
              ciLevel:
                type: number
              effectSize:
                type: object
                properties:
                  kind:
                    enum:
                      - cohens-d
                      - relative-lift
                      - cramers-v
                      - odds-ratio
                  value:
                    type: number
                required:
                  - kind
                  - value
                additionalProperties: false
              statistic:
                type:
                  - number
                  - 'null'
              pRaw:
                type:
                  - number
                  - 'null'
              pAdjusted:
                type:
                  - number
                  - 'null'
              correction:
                enum:
                  - none
                  - holm
                  - bh
              correctionBudget:
                type: number
              significantAfterCorrection:
                type:
                  - boolean
                  - 'null'
              practicalReading:
                anyOf:
                  - const: meaningful
                  - const: negligible
                  - const: inconclusive
                  - const: harmful
                  - type: 'null'
              assumptionChecks:
                type: array
                items:
                  type: object
                  properties:
                    check:
                      type: string
                    value:
                      type:
                        - number
                        - string
                    passed:
                      type: boolean
                    fallbackApplied:
                      type: string
                  required:
                    - check
                    - value
                    - passed
                  additionalProperties: false
              flags:
                type: array
                items:
                  enum:
                    - unit-mismatch
                    - autocorrelation
                    - simpson-reversal
                    - survivorship-risk
                    - ecological-inference
                    - causal-language-blocked
                    - estimand-changed
                    - posthoc-power-refused
                    - underpowered
              caveats:
                type: array
                items:
                  type: object
                  properties:
                    source:
                      enum:
                        - S158
                        - S161
                    text:
                      type: string
                  required:
                    - source
                    - text
                  additionalProperties: false
              allowedAssertion:
                enum:
                  - establishes
                  - suggests
                  - inconclusive
                  - do-not-report
              notRunReason:
                enum:
                  - srm-detected
                  - insufficient-n
                  - assumption-unrecoverable
                  - capability-denied
                  - protocol-forbidden
              codeSha256:
                type: string
            required:
              - hypothesisId
              - method
              - n
              - estimate
              - ciLow
              - ciHigh
              - ciLevel
              - statistic
              - pRaw
              - pAdjusted
              - correction
              - correctionBudget
              - significantAfterCorrection
              - practicalReading
              - assumptionChecks
              - flags
              - caveats
              - allowedAssertion
              - codeSha256
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    method:
                      const: not-run
                then:
                  required:
                    - notRunReason
                  properties:
                    estimate:
                      type: 'null'
                    pRaw:
                      type: 'null'
                else:
                  not:
                    required:
                      - notRunReason
              - if:
                  properties:
                    correction:
                      const: none
                then:
                  properties:
                    correctionBudget:
                      const: 1
              - if:
                  properties:
                    allowedAssertion:
                      const: establishes
                then:
                  properties:
                    significantAfterCorrection:
                      const: true
                    practicalReading:
                      const: meaningful
                    flags:
                      not:
                        contains:
                          enum:
                            - causal-language-blocked
                            - simpson-reversal
        verdict:
          enum:
            - valid
            - valid-with-caveats
            - invalid-design
        mdeReport:
          type: array
          items:
            type: object
            properties:
              hypothesisId:
                type: string
              achievedMde:
                type: number
            required:
              - hypothesisId
              - achievedMde
            additionalProperties: false
      required:
        - reportId
        - mode
        - domainProfile
        - inputSnapshotSha256
        - specDigest
        - seed
        - runtime
        - results
        - verdict
      additionalProperties: false
      allOf:
        - if:
            required:
              - srm
            properties:
              srm:
                properties:
                  detected:
                    const: true
          then:
            properties:
              verdict:
                const: invalid-design
        - if:
            properties:
              mode:
                not:
                  enum:
                    - experiment
                    - confirmatory
          then:
            properties:
              results:
                items:
                  properties:
                    allowedAssertion:
                      not:
                        const: establishes
---

# 统计分析（S161）

> Work Skill · v2 实体编号 S161 · 领域 Data
> 依据 `requirements/work-stack-v2/skills/S161-statistical-analysis.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个具体问题：「这组已经过校验的数据，对一个事先写下的统计假设，能给出多大、多确定的定量结论？」

## 验证分流后再做检验

1. 核对数据快照、上游校验和预注册记录。对实验先用执行器按随机化单位计算实际分流，与预注册比例比较，并保留执行器给出的卡方统计量、p 值和分流计数。
2. 当分流比例失衡检验得出 `pValue < 0.001` 时，输出 `srm.detected = true` 和 `verdict = "invalid-design"`。每条原假设仍出现在 `results`，设 `method = "not-run"`、`notRunReason = "srm-detected"`、`n = {}`、`allowedAssertion = "do-not-report"`。估计值、置信区间端点、假设检验 p 值和统计量均为 JSON `null`，保留预注册的校正信息。先由实验负责人排查分流。
3. 返回单一 JSON 对象，保留执行器的快照、方案与代码摘要。输出遇到极小的有限 p 值时用合法 JSON 数值，可使用科学记数法。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S161-statistical-analysis.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S161-statistical-analysis.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：（见实体文档）
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`data/skills/statistical-analysis/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `K-Dense-AI/claude-scientific-skills`（`skills/statistical-analysis/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S161 的行；本文件不复述矩阵。
