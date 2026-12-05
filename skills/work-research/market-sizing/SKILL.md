---
name: market-sizing
version: 1.0.1
capability_id: WX-WORK-S167
metadata:
  work:
    stableId: S167
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - sandbox.exec
      optional: []
    provenance:
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/market-research-reports/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "reference-only"
        copied: false
      - repo: "Refound AI / lenny-skills"
        path: "skills/evaluating-startup-ideas/references/artifacts.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S167
    inputSchema:
      type: object
      properties:
        marketKind:
          enum:
            - product-or-service
            - real-estate-submarket
            - energy-commodity-or-service
        marketDefinition:
          type: object
          properties:
            buyer:
              type: string
            offering:
              type: string
            geography:
              type: string
            jurisdiction:
              enum:
                - CN
                - US
                - other
            currency:
              type: string
              pattern: ^[A-Z]{3}$
            baseYear:
              type: number
            priceBasis:
              enum:
                - nominal
                - real
            taxBasis:
              enum:
                - incl-tax
                - excl-tax
            unit:
              type: string
            denominatorId:
              type: string
            taxonomy:
              type: object
              properties:
                scheme:
                  enum:
                    - GB/T4754-2017
                    - NAICS-2022
                    - other
                code:
                  type: string
              required:
                - scheme
                - code
              additionalProperties: false
          required:
            - buyer
            - offering
            - geography
            - jurisdiction
            - currency
            - baseYear
            - priceBasis
            - taxBasis
            - unit
            - denominatorId
          additionalProperties: false
        dataPoints:
          type: array
          items:
            type: object
            properties:
              dataPointId:
                type: string
              value:
                type: number
              unit:
                type: string
              currency:
                type: string
                pattern: ^[A-Z]{3}$
              denominatorId:
                type: string
              valueBasis:
                enum:
                  - end-customer-spend
                  - vendor-revenue
                  - channel-revenue
                  - stock
                  - flow
                  - count
                  - price
                  - ratio
              asOf:
                type: string
              sourceId:
                type: string
              citationAnchor:
                type: string
              fxRate:
                type: number
              fxAsOf:
                type: string
            required:
              - dataPointId
              - value
              - unit
              - denominatorId
              - valueBasis
              - asOf
            additionalProperties: false
        topDown:
          type: object
          properties:
            components:
              type: array
              items:
                type: object
                properties:
                  componentId:
                    type: string
                  coverageKey:
                    type: string
                  dataPointIds:
                    type: array
                    items:
                      type: string
                required:
                  - componentId
                  - coverageKey
                  - dataPointIds
                additionalProperties: false
          required:
            - components
          additionalProperties: false
        bottomUp:
          type: object
          properties:
            segments:
              type: array
              items:
                type: object
                properties:
                  segmentId:
                    type: string
                  coverageKey:
                    type: string
                  drivers:
                    type: array
                    items:
                      type: object
                      properties:
                        driverId:
                          type: string
                        role:
                          enum:
                            - count
                            - addressable
                            - quantity
                            - price
                        dataPointId:
                          type: string
                        assumption:
                          type: object
                          properties:
                            value:
                              type: number
                            rationale:
                              type: string
                          required:
                            - value
                            - rationale
                          additionalProperties: false
                      required:
                        - driverId
                        - role
                      additionalProperties: false
                required:
                  - segmentId
                  - coverageKey
                  - drivers
                additionalProperties: false
          required:
            - segments
          additionalProperties: false
        scenarios:
          type: array
          items:
            type: object
            properties:
              scenarioId:
                type: string
              label:
                type: string
              serviceableFraction:
                type: number
                minimum: 0
                maximum: 1
              obtainableShare:
                type: number
                minimum: 0
                maximum: 1
              horizonYears:
                type: number
              constraints:
                type: array
                items:
                  type: string
              shareJustification:
                type: string
            required:
              - scenarioId
              - label
              - serviceableFraction
              - obtainableShare
              - horizonYears
              - constraints
            additionalProperties: false
          minItems: 2
          maxItems: 5
        tolerancePct:
          type: number
          minimum: 5
          maximum: 50
        sensitivityStepPct:
          type: number
        maxStalenessYears:
          type: number
        growth:
          type: object
          properties:
            cagrPct:
              type: number
            years:
              type: number
            dataPointId:
              type: string
          required:
            - cagrPct
            - years
          additionalProperties: false
      required:
        - marketKind
        - marketDefinition
        - dataPoints
        - scenarios
      additionalProperties: false
      anyOf:
        - required:
            - topDown
        - required:
            - bottomUp
    outputSchema:
      type: object
      properties:
        marketDefinition:
          type: object
          properties:
            buyer:
              type: string
            offering:
              type: string
            geography:
              type: string
            jurisdiction:
              enum:
                - CN
                - US
                - other
            currency:
              type: string
            baseYear:
              type: number
            priceBasis:
              enum:
                - nominal
                - real
            taxBasis:
              enum:
                - incl-tax
                - excl-tax
            unit:
              type: string
            denominatorId:
              type: string
            taxonomy:
              type: object
              properties:
                scheme:
                  enum:
                    - GB/T4754-2017
                    - NAICS-2022
                    - other
                code:
                  type: string
              required:
                - scheme
                - code
              additionalProperties: false
          required:
            - buyer
            - offering
            - geography
            - jurisdiction
            - currency
            - baseYear
            - priceBasis
            - taxBasis
            - unit
            - denominatorId
          additionalProperties: false
        tamTopDown:
          type: object
          properties:
            value:
              type: number
            components:
              type: array
              items:
                type: object
                properties:
                  componentId:
                    type: string
                  value:
                    type: number
                  residual:
                    type: boolean
                required:
                  - componentId
                  - value
                  - residual
                additionalProperties: false
          required:
            - value
            - components
          additionalProperties: false
        tamBottomUp:
          type: object
          properties:
            value:
              type: number
            segments:
              type: array
              items:
                type: object
                properties:
                  segmentId:
                    type: string
                  value:
                    type: number
                  driverTrace:
                    type: string
                required:
                  - segmentId
                  - value
                  - driverTrace
                additionalProperties: false
          required:
            - value
            - segments
          additionalProperties: false
        reconciliation:
          type: object
          properties:
            status:
              enum:
                - reconciled
                - unreconciled
                - single-method
            gapPct:
              type: number
            tolerancePct:
              type: number
            scopeDifferences:
              type: array
              items:
                type: string
          required:
            - status
            - tolerancePct
            - scopeDifferences
          additionalProperties: false
        scenarios:
          type: array
          items:
            type: object
            properties:
              scenarioId:
                type: string
              tamBasis:
                enum:
                  - top-down
                  - bottom-up
                  - range
              sam:
                type: number
              som:
                type: number
              horizonYears:
                type: number
              notARevenueForecast:
                const: true
            required:
              - scenarioId
              - tamBasis
              - sam
              - som
              - horizonYears
              - notARevenueForecast
            additionalProperties: false
        sensitivity:
          type: array
          items:
            type: object
            properties:
              driverId:
                type: string
              kind:
                enum:
                  - source
                  - assumption
              somDeltaPctDown:
                type: number
              somDeltaPctUp:
                type: number
            required:
              - driverId
              - kind
              - somDeltaPctDown
              - somDeltaPctUp
            additionalProperties: false
          maxItems: 5
        assumptions:
          type: array
          items:
            type: object
            properties:
              id:
                type: string
              value:
                type: number
              rationale:
                type: string
            required:
              - id
              - value
              - rationale
            additionalProperties: false
        staleDataPoints:
          type: array
          items:
            type: string
        calculatorRun:
          type: object
          properties:
            runId:
              type: string
            engineVersion:
              type: string
            inputHash:
              type: string
          required:
            - runId
            - engineVersion
            - inputHash
          additionalProperties: false
        verdict:
          enum:
            - decision-grade
            - directional
            - not-computable
        caveats:
          type: array
          items:
            type: string
      required:
        - marketDefinition
        - reconciliation
        - scenarios
        - sensitivity
        - assumptions
        - staleDataPoints
        - calculatorRun
        - verdict
        - caveats
      additionalProperties: false
      allOf:
        - if:
            properties:
              reconciliation:
                properties:
                  status:
                    const: unreconciled
          then:
            properties:
              reconciliation:
                properties:
                  scopeDifferences:
                    minItems: 1
              verdict:
                not:
                  const: decision-grade
        - if:
            properties:
              reconciliation:
                properties:
                  status:
                    const: single-method
          then:
            properties:
              verdict:
                not:
                  const: decision-grade
        - if:
            properties:
              verdict:
                not:
                  const: decision-grade
          then:
            properties:
              caveats:
                minItems: 1
---

# 市场规模测算（S167）

> Work Skill · v2 实体编号 S167 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S167-market-sizing.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个问题：「在明确的市场定义、口径与时点下，这个市场有多大、我们能拿到多少，以及这个数字对哪几个假设最敏感？」

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S167-market-sizing.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S167-market-sizing.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `K-Dense-AI/claude-scientific-skills`（`skills/market-research-reports/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 reference-only）
- `Refound AI / lenny-skills`（`skills/evaluating-startup-ideas/references/artifacts.md`，commit `13598cc54e09…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S167 的行；本文件不复述矩阵。
