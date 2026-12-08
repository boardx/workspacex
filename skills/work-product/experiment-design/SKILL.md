---
name: experiment-design
version: 1.0.3
capability_id: WX-WORK-S071
metadata:
  work:
    stableId: S071
    domain: "Product"
    riskClass: low
    dependencies:
      required: []
      optional:
        - sandbox.exec
    provenance:
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/experimental-design/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/statistical-power/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/product-experiments/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S071
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - online-ab
            - cluster
            - switchback
            - usability-comparison
        domainProfile:
          enum:
            - product
            - ux
            - learning
        change:
          type: object
          properties:
            summary:
              type: string
              maxLength: 1000
            changeRisk:
              enum:
                - reversible-low
                - reversible-high
                - irreversible
            touchesPricing:
              type: boolean
            isEstablishedPractice:
              type: boolean
            sourceHypothesisRef:
              type: object
              properties:
                skill:
                  const: S074
                reportId:
                  type: string
                hypothesisId:
                  type: string
              required:
                - skill
                - reportId
                - hypothesisId
              additionalProperties: false
          required:
            - summary
            - changeRisk
            - touchesPricing
            - isEstablishedPractice
          additionalProperties: false
        units:
          type: object
          properties:
            randomizationUnit:
              enum:
                - user
                - account
                - session
                - classroom
                - school
                - geo
                - time-slice
            analysisUnit:
              enum:
                - user
                - account
                - session
                - student
                - classroom
                - geo
                - time-slice
            exposureTrigger:
              type: string
            triggerRate:
              type: number
              exclusiveMinimum: 0
              maximum: 1
            analysisPopulation:
              enum:
                - triggered
                - all-assigned
            meanClusterSize:
              type: number
            icc:
              type: number
              minimum: 0
              exclusiveMaximum: 1
          required:
            - randomizationUnit
            - analysisUnit
            - exposureTrigger
          additionalProperties: false
        interference:
          type: object
          properties:
            sharedSupply:
              type: boolean
            socialOrCollab:
              type: boolean
            sharedInstructor:
              type: boolean
            carryoverWashoutMinutes:
              type: number
              minimum: 0
          required:
            - sharedSupply
            - socialOrCollab
            - sharedInstructor
          additionalProperties: false
        dataBinding:
          type: object
          properties:
            unitKey:
              type: string
            armColumn:
              type: string
          required:
            - unitKey
            - armColumn
          additionalProperties: false
        schedule:
          type: object
          properties:
            plannedStartAt:
              type: string
              format: date-time
          required:
            - plannedStartAt
          additionalProperties: false
        primarySided:
          enum:
            - two-sided
            - one-sided
        metrics:
          type: object
          properties:
            primary:
              type: object
              properties:
                metricId:
                  type: string
                metricRef:
                  type: object
                  properties:
                    skill:
                      const: S072
                    reportId:
                      type: string
                  required:
                    - skill
                    - reportId
                  additionalProperties: false
                column:
                  type: string
                numerator:
                  type: string
                denominator:
                  type: string
                kind:
                  enum:
                    - proportion
                    - mean
                    - ratio
                baseline:
                  type: number
                sd:
                  type: number
                unit:
                  type: string
                practicalThreshold:
                  type: number
                  exclusiveMinimum: 0
                direction:
                  enum:
                    - increase
                    - decrease
                nonInferiorityMargin:
                  type: number
                  exclusiveMinimum: 0
              required:
                - metricId
                - column
                - kind
                - baseline
                - unit
                - practicalThreshold
                - direction
              additionalProperties: false
              allOf:
                - if:
                    required:
                      - kind
                    properties:
                      kind:
                        const: mean
                  then:
                    required:
                      - sd
                - if:
                    required:
                      - kind
                    properties:
                      kind:
                        const: ratio
                  then:
                    required:
                      - numerator
                      - denominator
                - if:
                    required:
                      - kind
                    properties:
                      kind:
                        const: proportion
                  then:
                    properties:
                      baseline:
                        exclusiveMinimum: 0
                        exclusiveMaximum: 1
            guardrails:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  metricRef:
                    type: object
                    properties:
                      skill:
                        const: S072
                      reportId:
                        type: string
                    required:
                      - skill
                      - reportId
                    additionalProperties: false
                  column:
                    type: string
                  numerator:
                    type: string
                  denominator:
                    type: string
                  kind:
                    enum:
                      - proportion
                      - mean
                      - ratio
                  baseline:
                    type: number
                  sd:
                    type: number
                  unit:
                    type: string
                  practicalThreshold:
                    type: number
                    exclusiveMinimum: 0
                  direction:
                    enum:
                      - increase
                      - decrease
                  nonInferiorityMargin:
                    type: number
                    exclusiveMinimum: 0
                required:
                  - metricId
                  - column
                  - kind
                  - baseline
                  - unit
                  - practicalThreshold
                  - direction
                  - nonInferiorityMargin
                additionalProperties: false
                allOf:
                  - if:
                      required:
                        - kind
                      properties:
                        kind:
                          const: mean
                    then:
                      required:
                        - sd
                  - if:
                      required:
                        - kind
                      properties:
                        kind:
                          const: ratio
                    then:
                      required:
                        - numerator
                        - denominator
                  - if:
                      required:
                        - kind
                      properties:
                        kind:
                          const: proportion
                    then:
                      properties:
                        baseline:
                          exclusiveMinimum: 0
                          exclusiveMaximum: 1
              minItems: 1
              maxItems: 5
            secondary:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  metricRef:
                    type: object
                    properties:
                      skill:
                        const: S072
                      reportId:
                        type: string
                    required:
                      - skill
                      - reportId
                    additionalProperties: false
                  column:
                    type: string
                  numerator:
                    type: string
                  denominator:
                    type: string
                  kind:
                    enum:
                      - proportion
                      - mean
                      - ratio
                  baseline:
                    type: number
                  sd:
                    type: number
                  unit:
                    type: string
                  practicalThreshold:
                    type: number
                    exclusiveMinimum: 0
                  direction:
                    enum:
                      - increase
                      - decrease
                  nonInferiorityMargin:
                    type: number
                    exclusiveMinimum: 0
                required:
                  - metricId
                  - column
                  - kind
                  - baseline
                  - unit
                  - practicalThreshold
                  - direction
                additionalProperties: false
                allOf:
                  - if:
                      required:
                        - kind
                      properties:
                        kind:
                          const: mean
                    then:
                      required:
                        - sd
                  - if:
                      required:
                        - kind
                      properties:
                        kind:
                          const: ratio
                    then:
                      required:
                        - numerator
                        - denominator
                  - if:
                      required:
                        - kind
                      properties:
                        kind:
                          const: proportion
                    then:
                      properties:
                        baseline:
                          exclusiveMinimum: 0
                          exclusiveMaximum: 1
              maxItems: 10
          required:
            - primary
            - guardrails
          additionalProperties: false
        traffic:
          type: object
          properties:
            eligibleUnitsPerDay:
              type: number
            trafficFraction:
              type: number
              exclusiveMinimum: 0
              maximum: 1
            maxDurationDays:
              type: integer
              minimum: 7
              maximum: 180
            minDurationDays:
              type: integer
              minimum: 7
            baselineRef:
              type: object
              properties:
                skill:
                  enum:
                    - S157
                    - S072
                reportId:
                  type: string
              required:
                - skill
                - reportId
              additionalProperties: false
          required:
            - eligibleUnitsPerDay
            - trafficFraction
            - maxDurationDays
          additionalProperties: false
        arms:
          type: array
          items:
            type: object
            properties:
              armId:
                type: string
              isControl:
                type: boolean
              weight:
                type: number
                exclusiveMinimum: 0
                maximum: 1
            required:
              - armId
              - isControl
              - weight
            additionalProperties: false
          minItems: 2
          maxItems: 6
          contains:
            required:
              - isControl
            properties:
              isControl:
                const: true
        alpha:
          type: number
          exclusiveMinimum: 0
          maximum: 0.1
        power:
          type: number
          minimum: 0.7
          maximum: 0.95
        stopping:
          anyOf:
            - type: object
              properties:
                kind:
                  const: fixed-horizon
              required:
                - kind
              additionalProperties: false
            - type: object
              properties:
                kind:
                  const: group-sequential
                looks:
                  type: integer
                  minimum: 2
                  maximum: 5
              required:
                - kind
                - looks
              additionalProperties: false
        requestedPeeking:
          type: boolean
        jurisdiction:
          enum:
            - CN
            - US
            - other
        participantsIncludeMinors:
          type: boolean
        fundingSource:
          enum:
            - us-federal
            - other
            - none
            - unknown
      required:
        - mode
        - change
        - units
        - interference
        - dataBinding
        - schedule
        - metrics
        - traffic
        - arms
      additionalProperties: false
      allOf:
        - if:
            required:
              - domainProfile
            properties:
              domainProfile:
                const: learning
          then:
            required:
              - participantsIncludeMinors
        - if:
            required:
              - mode
            properties:
              mode:
                const: cluster
          then:
            properties:
              units:
                properties:
                  randomizationUnit:
                    enum:
                      - account
                      - classroom
                      - school
                      - geo
        - if:
            required:
              - mode
            properties:
              mode:
                const: switchback
          then:
            properties:
              units:
                properties:
                  randomizationUnit:
                    const: time-slice
              interference:
                required:
                  - carryoverWashoutMinutes
    outputSchema:
      anyOf:
        - type: object
          properties:
            designId:
              type: string
            designVersion:
              type: number
            designDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            hypothesesDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            status:
              enum:
                - frozen
                - not-run
                - infeasible
                - needs-human
            diagnostics:
              type: array
              items:
                type: string
            touchesPricing:
              type: boolean
            worthRunning:
              type: object
              properties:
                verdict:
                  enum:
                    - run-experiment
                    - ship-without-test
                    - underpowered-alternative
                    - human-decision
                reasons:
                  type: array
                  items:
                    type: string
                postLaunchGuardrails:
                  type: array
                  items:
                    type: string
              required:
                - verdict
                - reasons
              additionalProperties: false
            units:
              type: object
              properties:
                randomizationUnit:
                  type: string
                analysisUnit:
                  type: string
                exposureTrigger:
                  type: string
                design:
                  enum:
                    - individual
                    - cluster
                    - switchback
                    - geo
                    - within-subject
                clusterAdjustment:
                  type: object
                  properties:
                    designEffect:
                      type: number
                    icc:
                      type: number
                    meanClusterSize:
                      type: number
                  required:
                    - designEffect
                    - icc
                    - meanClusterSize
                  additionalProperties: false
                carryoverWashoutMinutes:
                  type: number
              required:
                - randomizationUnit
                - analysisUnit
                - exposureTrigger
                - design
              additionalProperties: false
            arms:
              type: array
              items:
                type: object
                properties:
                  armId:
                    type: string
                  isControl:
                    type: boolean
                  weight:
                    type: number
                required:
                  - armId
                  - isControl
                  - weight
                additionalProperties: false
            hypotheses:
              type: array
              items:
                type: object
                properties:
                  hypothesisId:
                    type: string
                  origin:
                    const: preregistered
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
            multiplicity:
              type: object
              properties:
                secondary:
                  enum:
                    - holm
                    - bh
                    - none-no-secondary
              required:
                - secondary
              additionalProperties: false
            sampleSize:
              type: object
              properties:
                perArm:
                  type: object
                  additionalProperties:
                    type: number
                total:
                  type: number
                mdeAbsolute:
                  type: number
                mdeRelative:
                  type: [number, 'null']
                analysisPopulation:
                  enum:
                    - triggered
                    - all-assigned
                dilutionFactor:
                  type: number
                inputsUsed:
                  type: object
                  properties:
                    baseline:
                      type: number
                    baselineSource:
                      enum:
                        - server-report
                        - caller-declared
                    alpha:
                      type: number
                    power:
                      type: number
                  required:
                    - baseline
                    - baselineSource
                    - alpha
                    - power
                  additionalProperties: false
              required:
                - perArm
                - total
                - mdeAbsolute
                - mdeRelative
                - analysisPopulation
                - dilutionFactor
                - inputsUsed
              additionalProperties: false
            duration:
              type: object
              properties:
                days:
                  type: number
                wholeWeeks:
                  type: number
                achievableMdeAtMax:
                  type: number
              required:
                - days
                - wholeWeeks
              additionalProperties: false
            stopping:
              anyOf:
                - type: object
                  properties:
                    kind:
                      const: fixed-horizon
                  required:
                    - kind
                  additionalProperties: false
                - type: object
                  properties:
                    kind:
                      const: group-sequential
                    looks:
                      type: number
                    spending:
                      const: obrien-fleming
                    boundariesZ:
                      type: array
                      items:
                        type: number
                  required:
                    - kind
                    - looks
                    - spending
                    - boundariesZ
                  additionalProperties: false
            harmStops:
              type: array
              items:
                type: object
                properties:
                  metricId:
                    type: string
                  boundaryZ:
                    type: number
                required:
                  - metricId
                  - boundaryZ
                additionalProperties: false
            assignment:
              type: object
              properties:
                method:
                  enum:
                    - hash-bucket
                    - stratified-permuted-block
                salt:
                  type: string
                buckets:
                  const: 10000
                strata:
                  type: array
                  items:
                    type: string
                seed:
                  type: number
              required:
                - method
                - salt
                - buckets
                - seed
              additionalProperties: false
            decisionRules:
              type: array
              items:
                type: object
                properties:
                  primary:
                    enum:
                      - meaningful
                      - negligible
                      - inconclusive
                      - harmful
                  guardrail:
                    enum:
                      - ok
                      - harmful
                  action:
                    enum:
                      - ship
                      - iterate
                      - kill
                      - escalate
                required:
                  - primary
                  - guardrail
                  - action
                additionalProperties: false
            twymanThreshold:
              type: number
            precheckContract:
              type: object
              properties:
                unitKey:
                  type: string
                armColumn:
                  type: string
                designedAllocation:
                  type: object
                  additionalProperties:
                    type: number
                startAt:
                  type: string
                  format: date-time
                endAt:
                  type: string
                  format: date-time
                blindedMetrics:
                  type: array
                  items:
                    type: string
              required:
                - unitKey
                - armColumn
                - designedAllocation
                - startAt
                - endAt
                - blindedMetrics
              additionalProperties: false
            analysisContract:
              type: object
              properties:
                hypotheses:
                  type: array
                  items:
                    type: object
                    properties:
                      hypothesisId:
                        type: string
                      origin:
                        const: preregistered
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
              required:
                - hypotheses
                - experimentDesign
              additionalProperties: false
            rewrites:
              type: array
              items:
                type: object
                properties:
                  from:
                    type: string
                  to:
                    type: string
                  why:
                    type: string
                required:
                  - from
                  - to
                  - why
                additionalProperties: false
            complianceFlags:
              type: array
              items:
                enum:
                  - cn-pricing-discrimination-review
                  - cn-minor-guardian-consent
                  - cn-algorithm-opt-out
                  - us-ferpa-review
                  - us-irb-review
                  - us-price-disclosure-review
            amendments:
              type: array
              items:
                type: object
                properties:
                  fromVersion:
                    type: number
                  reason:
                    type: string
                  afterUnblinding:
                    type: boolean
                required:
                  - fromVersion
                  - reason
                  - afterUnblinding
                additionalProperties: false
            computeReceipt:
              type: object
              properties:
                script:
                  const: design-calc.mjs
                scriptVersion:
                  type: string
                inputDigest:
                  type: string
              required:
                - script
                - scriptVersion
                - inputDigest
              additionalProperties: false
          required:
            - designId
            - designVersion
            - designDigest
            - hypothesesDigest
            - status
            - worthRunning
            - units
            - arms
            - hypotheses
            - multiplicity
            - rewrites
            - complianceFlags
            - amendments
            - computeReceipt
          additionalProperties: false
          allOf:
            - if:
                properties:
                  status:
                    const: frozen
              then:
                required: [sampleSize, duration, stopping, harmStops, assignment, decisionRules, twymanThreshold, precheckContract, analysisContract]
                properties:
                  worthRunning:
                    properties:
                      verdict:
                        const: run-experiment
              else:
                not:
                  anyOf:
                    - required: [precheckContract]
                    - required: [analysisContract]
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [InvalidInput, PseudoReplication, SourceRefNotFound, OutputInvariantViolation]
                path:
                  type: string
              required: [code, path]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 实验设计（S071）

> Work Skill · v2 实体编号 S071 · 领域 Product
> 依据 `requirements/work-stack-v2/skills/S071-experiment-design.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

单元与真重复层级、干扰因素、设计选择、闭式样本量，叠加业务闸门（值不值得做实验、稀释、护栏、holdout）。

用确定性计算生成每组样本量和总体样本量。将输入中的基线、绝对 MDE、显著性水平、功效、单双侧、分配权重、稀释及可用流量按原口径交给计算过程。核对 `sampleSize.total` 等于 `perArm` 之和，不改写脚本给出的数值。把所需天数向上取整到整周并遵守最短时长；超过上限时报告可达 MDE 和不可行状态，不放宽显著性水平或功效。

冻结时用同一组假设和分配权重填写前检与分析契约。起始时间采用 `schedule.plannedStartAt`，终止时间以完整天数推算。用实际计算回执记录输入与脚本版本，对规范化后的设计正文和假设数组分别求摘要；分析契约的预注册摘要使用同一 `hypothesesDigest`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S071-experiment-design.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S071-experiment-design.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
