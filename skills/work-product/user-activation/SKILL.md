---
name: user-activation
version: 1.0.1
capability_id: WX-WORK-S074
metadata:
  work:
    stableId: S074
    domain: "Product"
    riskClass: low
    dependencies:
      required:
        - analytics.read
        - sandbox.exec
      optional: []
    provenance:
      - repo: "RefoundAI/lenny-skills"
        path: "skills/user-onboarding-activation/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/metrics-review/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S074
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - define
            - diagnose
            - readout
        locale:
          enum:
            - zh-CN
            - en-US
        jurisdiction:
          enum:
            - CN
            - US
            - other
        unit:
          enum:
            - user
            - account
        dataset:
          type: object
          properties:
            datasetRef:
              type: string
            dataCutoff:
              type: string
              format: date-time
            subjectIdKind:
              const: pseudonymous
            eventTaxonomy:
              type: array
              items:
                type: object
                properties:
                  event:
                    type: string
                  description:
                    type: string
                required:
                  - event
                  - description
                additionalProperties: false
            consentCoverage:
              type: object
              properties:
                preConsentEventsDropped:
                  enum:
                    - true
                    - false
                    - unknown
                droppedShare:
                  type: number
                  minimum: 0
                  maximum: 1
              required:
                - preConsentEventsDropped
              additionalProperties: false
          required:
            - datasetRef
            - dataCutoff
            - subjectIdKind
            - eventTaxonomy
            - consentCoverage
          additionalProperties: false
        retention:
          type: object
          properties:
            event:
              type: string
            horizonDays:
              type: number
            activeRule:
              oneOf:
                - const: any
                - type: object
                  properties:
                    minCount:
                      type: number
                  required:
                    - minCount
                  additionalProperties: false
          required:
            - event
            - horizonDays
            - activeRule
          additionalProperties: false
        candidates:
          type: array
          items:
            type: object
            properties:
              event:
                type: string
              threshold:
                type: number
              windowDays:
                type: number
              accountRule:
                type: object
                properties:
                  minUsers:
                    type: number
                required:
                  - minUsers
                additionalProperties: false
            required:
              - event
              - threshold
              - windowDays
            additionalProperties: false
        funnelSteps:
          type: array
          items:
            type: object
            properties:
              stepId:
                type: string
              event:
                type: string
            required:
              - stepId
              - event
            additionalProperties: false
        ordered:
          type: boolean
        timeBudgetMinutes:
          type: number
        segmentKeys:
          type: array
          items:
            type: string
          maxItems: 3
        activationDefinitionRef:
          type: string
        experimentResult:
          type: object
          properties:
            experimentId:
              type: string
            arms:
              type: array
              items:
                type: object
                properties:
                  armId:
                    type: string
                  n:
                    type: integer
                    minimum: 0
                  activated:
                    type: integer
                    minimum: 0
                  retained:
                    oneOf:
                      - type: integer
                        minimum: 0
                      - type: 'null'
                required:
                  - armId
                  - n
                  - activated
                  - retained
                additionalProperties: false
            activationTest:
              $ref: '#/definitions/testResult'
            retentionTest:
              oneOf:
                - $ref: '#/definitions/testResult'
                - type: 'null'
            retentionMatured:
              type: boolean
          required:
            - experimentId
            - arms
            - activationTest
            - retentionTest
            - retentionMatured
          additionalProperties: false
        kMin:
          type: integer
          minimum: 20
      required:
        - mode
        - locale
        - unit
        - dataset
      additionalProperties: false
      definitions:
        testResult:
          type: object
          properties:
            pValue:
              type: number
              minimum: 0
              maximum: 1
            ciLow:
              type: number
            ciHigh:
              type: number
            alpha:
              type: number
              minimum: 0
              maximum: 1
          required:
            - pValue
            - ciLow
            - ciHigh
            - alpha
          additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: diagnose
          then:
            required:
              - funnelSteps
            properties:
              funnelSteps:
                minItems: 2
        - if:
            properties:
              mode:
                const: readout
          then:
            required:
              - experimentResult
              - activationDefinitionRef
            properties: {}
    outputSchema:
      anyOf:
        - type: object
          properties:
            reportId:
              type: string
            mode:
              enum:
                - define
                - diagnose
                - readout
            unit:
              enum:
                - user
                - account
            locale:
              enum:
                - zh-CN
                - en-US
            datasetRef:
              type: string
            dataCutoff:
              type: string
              format: date-time
            population:
              type: object
              properties:
                subjects:
                  type: integer
                  minimum: 0
                censored:
                  type: [integer, 'null']
                  minimum: 0
                excludedPreConsent:
                  oneOf:
                    - type: integer
                      minimum: 0
                    - const: unknown
              required:
                - subjects
                - censored
                - excludedPreConsent
              additionalProperties: false
            topOfFunnelBiased:
              type: boolean
            definition: &activationDefinitionSchema
              type: object
              properties:
                definitionId:
                  type: string
                event:
                  type: string
                threshold:
                  type: number
                windowDays:
                  type: number
                accountRule:
                  type: object
                  properties:
                    minUsers:
                      type: number
                  required:
                    - minUsers
                  additionalProperties: false
                kind:
                  enum:
                    - aha
                    - habit
                causalStatus:
                  enum:
                    - correlational
                    - experiment-supported
                evidence:
                  type: object
                  properties:
                    coverage:
                      type: number
                      minimum: 0.15
                      maximum: 0.85
                    retainedIfReached:
                      type: number
                      minimum: 0
                      maximum: 1
                    retainedIfNot:
                      type: number
                      minimum: 0
                      maximum: 1
                    lift:
                      type: number
                    liftCi95:
                      type: array
                      items:
                        type: number
                      minItems: 2
                      maxItems: 2
                    precision:
                      type: number
                      minimum: 0
                      maximum: 1
                    recall:
                      type: number
                      minimum: 0
                      maximum: 1
                    f1:
                      type: number
                      minimum: 0
                      maximum: 1
                  required:
                    - coverage
                    - retainedIfReached
                    - retainedIfNot
                    - lift
                    - liftCi95
                    - precision
                    - recall
                    - f1
                  additionalProperties: false
                retention:
                  type: object
                  properties:
                    event:
                      type: string
                    horizonDays:
                      type: number
                  required:
                    - event
                    - horizonDays
                  additionalProperties: false
              required:
                - definitionId
                - event
                - threshold
                - windowDays
                - kind
                - causalStatus
                - evidence
                - retention
              additionalProperties: false
            ahaDefinition: *activationDefinitionSchema
            segmentBreakdowns:
              type: array
              items:
                type: object
                properties:
                  key: {type: string}
                  label: {type: string}
                  stepId: {type: string}
                  eligible: {type: integer, minimum: 0}
                  reached: {type: integer, minimum: 0}
                  suppressed: {type: boolean}
                required: [key, label, stepId, eligible, reached, suppressed]
                additionalProperties: false
            runnersUp:
              type: array
              items:
                type: object
                properties:
                  event:
                    type: string
                  threshold:
                    type: number
                  windowDays:
                    type: number
                  f1:
                    type: number
                    minimum: 0
                    maximum: 1
                required:
                  - event
                  - threshold
                  - windowDays
                  - f1
                additionalProperties: false
            rejected:
              type: array
              items:
                type: object
                properties:
                  event:
                    type: string
                  threshold:
                    type: number
                  windowDays:
                    type: number
                  reason:
                    enum:
                      - bar-too-low
                      - bar-too-high
                      - small-cell
                      - no-lift
                required:
                  - event
                  - threshold
                  - windowDays
                  - reason
                additionalProperties: false
            funnel:
              type: array
              items:
                type: object
                properties:
                  stepId:
                    type: string
                  reached:
                    type: [integer, 'null']
                    minimum: 0
                  conversionFromPrev:
                    type:
                      - number
                      - 'null'
                  medianMinutesFromStart:
                    type:
                      - number
                      - 'null'
                  withinBudget:
                    type: [integer, 'null']
                    minimum: 0
                  stillOpen:
                    type: [integer, 'null']
                    minimum: 0
                required:
                  - stepId
                  - reached
                  - conversionFromPrev
                  - medianMinutesFromStart
                  - stillOpen
                additionalProperties: false
            dropOffs:
              type: array
              items:
                type: object
                properties:
                  stepId:
                    type: string
                  lost:
                    type: integer
                    minimum: 0
                  score:
                    type: number
                  segmentContrast:
                    oneOf:
                      - type: object
                        properties:
                          key:
                            type: string
                          worst:
                            type: string
                          best:
                            type: string
                          gapPp:
                            type: number
                        required:
                          - key
                          - worst
                          - best
                          - gapPp
                        additionalProperties: false
                      - type: 'null'
                required:
                  - stepId
                  - lost
                  - score
                  - segmentContrast
                additionalProperties: false
            hypotheses:
              type: array
              items:
                type: object
                properties:
                  hypothesisId:
                    type: string
                  dropOffStepId:
                    type: string
                  statement:
                    type: string
                  targetMetric:
                    type: string
                  guardrail:
                    type: string
                required:
                  - hypothesisId
                  - dropOffStepId
                  - statement
                  - targetMetric
                  - guardrail
                additionalProperties: false
            readout:
              type: object
              properties:
                experimentId:
                  type: string
                verdict:
                  enum:
                    - activation-transfers
                    - activation-only
                    - activation-harms-retention
                    - no-activation-effect
                    - pending-retention
                escalate:
                  type: boolean
              required:
                - experimentId
                - verdict
                - escalate
              additionalProperties: false
              if:
                properties:
                  verdict:
                    const: activation-harms-retention
              then:
                properties:
                  escalate:
                    const: true
            suppressedCells:
              type: integer
              minimum: 0
            gaps:
              type: array
              items:
                type: string
            computeReceipt:
              type: object
              properties:
                script:
                  const: activation-metrics.mjs
                scriptVersion:
                  type: string
                inputDigest:
                  type: string
                  pattern: ^[0-9a-f]{64}$
              required:
                - script
                - scriptVersion
                - inputDigest
              additionalProperties: false
          required:
            - reportId
            - mode
            - unit
            - locale
            - datasetRef
            - dataCutoff
            - population
            - topOfFunnelBiased
            - suppressedCells
            - gaps
            - computeReceipt
          additionalProperties: false
          if:
            required:
              - definition
            properties:
              definition:
                properties:
                  causalStatus:
                    const: experiment-supported
          then:
            required:
              - readout
            properties:
              readout:
                properties:
                  verdict:
                    const: activation-transfers
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum: [INPUT_INVALID, ACTIVATION_DATASET_NOT_GRANTED, RAW_IDENTIFIER_DETECTED, RETENTION_DEFINITION_MISSING, EVENT_NOT_IN_TAXONOMY, UNIT_MISMATCH, INSUFFICIENT_COHORT, ALL_CANDIDATES_CENSORED, DEFINITION_NOT_FOUND, EXPERIMENT_RESULT_NOT_VERIFIED]
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 用户激活分析（S074）

> Work Skill · v2 实体编号 S074 · 领域 Product
> 依据 `requirements/work-stack-v2/skills/S074-user-activation.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

激活里程碑必须与长期留存相关，门槛过低（大量到达但留存仍低）要能检出；对数据集访问做假名化核实，k 阈值不低于 20。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S074-user-activation.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S074-user-activation.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：analytics.read, sandbox.exec
- optional：无
- 完整依赖与授权边界见实体文档对应章节。
