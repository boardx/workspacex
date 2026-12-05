---
name: data-storytelling
version: 1.0.1
capability_id: WX-WORK-S172
metadata:
  work:
    stableId: S172
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - artifact.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/analyze/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "instructions/power-bi-report-design-best-practices.instructions.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S172
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - analysis-readout
            - evidence-readout
            - ad-hoc
        runId:
          type: string
        upstreamRefs:
          type: object
          properties:
            statisticalReportId:
              type: string
            visualizationResultId:
              type: string
            validationReportId:
              type: string
            evidenceReviewReportId:
              type: string
            synthesisId:
              type: string
          additionalProperties: false
        inlineResults:
          type: array
          items:
            type: object
            properties:
              resultId:
                type: string
              statement:
                type: string
              value:
                type: number
              unit:
                type: string
              denominator:
                type: string
              source:
                type: string
            required:
              - resultId
              - statement
              - source
            additionalProperties: false
          maxItems: 20
        question:
          type: string
          maxLength: 500
        audience:
          type: object
          properties:
            level:
              enum:
                - exec
                - manager
                - practitioner
                - external
            numeracy:
              enum:
                - low
                - high
            timeBudget:
              enum:
                - 60s
                - 5min
                - deep
            priorBeliefs:
              type: array
              items:
                type: string
              maxItems: 5
          required:
            - level
            - numeracy
            - timeBudget
          additionalProperties: false
        domainProfile:
          enum:
            - general
            - clinical
            - esg
            - public-sector
            - learning-analytics
            - ux-research
        locale:
          enum:
            - zh-CN
            - en-US
        jurisdiction:
          enum:
            - CN
            - US
            - other
        format:
          enum:
            - narrative-md
            - slide-outline
            - spoken-script
      required:
        - mode
        - upstreamRefs
        - question
        - audience
        - locale
        - format
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: analysis-readout
          then:
            required:
              - runId
            properties:
              upstreamRefs:
                required:
                  - statisticalReportId
                  - validationReportId
        - if:
            properties:
              mode:
                const: evidence-readout
          then:
            required:
              - runId
            properties:
              upstreamRefs:
                required:
                  - evidenceReviewReportId
                  - synthesisId
        - if:
            properties:
              mode:
                not:
                  const: ad-hoc
          then:
            not:
              required:
                - inlineResults
        - if:
            properties:
              audience:
                properties:
                  level:
                    const: external
          then:
            properties:
              mode:
                not:
                  const: ad-hoc
    outputSchema:
      type: object
      properties:
        storyId:
          type: string
        mode:
          enum:
            - analysis-readout
            - evidence-readout
            - ad-hoc
        locale:
          enum:
            - zh-CN
            - en-US
        domainProfile:
          enum:
            - general
            - clinical
            - esg
            - public-sector
            - learning-analytics
            - ux-research
        format:
          enum:
            - narrative-md
            - slide-outline
            - spoken-script
        upstreamDigest:
          type: object
          properties:
            S161:
              type:
                - string
                - 'null'
            S164:
              type:
                - string
                - 'null'
            S158:
              type:
                - string
                - 'null'
            S171:
              type:
                - string
                - 'null'
            S063:
              type:
                - string
                - 'null'
          required:
            - S161
            - S164
            - S158
            - S171
            - S063
          additionalProperties: false
        governingMessage:
          type: object
          properties:
            text:
              type: string
            messageKind:
              enum:
                - finding
                - no-conclusion
                - mixed
            anchorRefs:
              type: array
              items:
                type: string
              minItems: 1
            assertionStrength:
              enum:
                - definitive
                - probable
                - preliminary
                - hypothesis
          required:
            - text
            - messageKind
            - anchorRefs
            - assertionStrength
          additionalProperties: false
          if:
            properties:
              messageKind:
                const: finding
          then:
            properties:
              assertionStrength:
                enum:
                  - definitive
                  - probable
        scqa:
          type: object
          properties:
            situation:
              type: string
            complication:
              type: string
            question:
              type: string
            answer:
              type: string
          required:
            - situation
            - complication
            - question
            - answer
          additionalProperties: false
        beats:
          type: array
          items:
            type: object
            properties:
              beatId:
                type: string
              headline:
                type: string
              body:
                type: string
                maxLength: 400
              anchor:
                type: object
                properties:
                  kind:
                    enum:
                      - S161-hypothesis
                      - S063-finding
                      - S171-claim
                      - inline
                  id:
                    type: string
                required:
                  - kind
                  - id
                additionalProperties: false
              chartId:
                type: string
              numbers:
                type: array
                items:
                  type: object
                  properties:
                    display:
                      type: string
                    sourceValue:
                      type: number
                    unit:
                      type: string
                    denominator:
                      type: string
                    roundedTo:
                      type: number
                  required:
                    - display
                    - sourceValue
                    - unit
                    - roundedTo
                  additionalProperties: false
                  if:
                    properties:
                      unit:
                        enum:
                          - '%'
                          - "\u7387"
                  then:
                    required:
                      - denominator
                    properties:
                      denominator:
                        minLength: 1
              upstreamAllowed:
                type: string
                not:
                  enum:
                    - do-not-report
                    - omit
              assertionStrength:
                enum:
                  - definitive
                  - probable
                  - preliminary
                  - hypothesis
              causalLanguage:
                type: boolean
              contrastClause:
                type: string
              implication:
                type: string
              overlapsWith:
                type: array
                items:
                  type: string
              optional:
                type: boolean
            required:
              - beatId
              - headline
              - body
              - anchor
              - numbers
              - upstreamAllowed
              - assertionStrength
              - causalLanguage
              - optional
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    upstreamAllowed:
                      enum:
                        - suggests
                        - likely
                then:
                  properties:
                    assertionStrength:
                      enum:
                        - probable
                        - preliminary
                        - hypothesis
              - if:
                  properties:
                    upstreamAllowed:
                      enum:
                        - preliminary
                then:
                  properties:
                    assertionStrength:
                      enum:
                        - preliminary
                        - hypothesis
              - if:
                  properties:
                    upstreamAllowed:
                      enum:
                        - inconclusive
                        - hypothesis-only
                then:
                  properties:
                    assertionStrength:
                      enum:
                        - hypothesis
        caveatsBlock:
          type: array
          items:
            type: object
            properties:
              source:
                enum:
                  - S158
                  - S161
                  - S164
                  - S171
                  - S063
              ruleOrFlag:
                type: string
              text:
                type: string
            required:
              - source
              - ruleOrFlag
              - text
            additionalProperties: false
        priorBeliefResponses:
          type: array
          items:
            type: object
            properties:
              belief:
                type: string
              stance:
                enum:
                  - confirmed
                  - contradicted
                  - not-addressed
              beatId:
                type: string
            required:
              - belief
              - stance
            additionalProperties: false
        openQuestionsForDecisionOwner:
          type: array
          items:
            type: string
        omittedResults:
          type: array
          items:
            type: object
            properties:
              ref:
                type: string
              reason:
                enum:
                  - do-not-report
                  - omit
                  - below-threshold
                  - time-budget
                  - chart-failed
            required:
              - ref
              - reason
            additionalProperties: false
        claimsLedger:
          type: array
          items:
            type: object
            properties:
              sentenceIndex:
                type: number
              anchorRef:
                type: string
              strength:
                enum:
                  - definitive
                  - probable
                  - preliminary
                  - hypothesis
            required:
              - sentenceIndex
              - anchorRef
              - strength
            additionalProperties: false
        rendered:
          type: string
        error:
          anyOf:
            - type: object
              properties:
                code:
                  const: UPSTREAM_REPORT_NOT_FOUND
                ref:
                  type: string
              required:
                - code
                - ref
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: UPSTREAM_NOT_IN_RUN
                ref:
                  type: string
                runId:
                  type: string
              required:
                - code
                - ref
                - runId
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: UPSTREAM_BLOCKED
                source:
                  enum:
                    - S158
                    - S161
                detail:
                  type: string
              required:
                - code
                - source
                - detail
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: NO_REPORTABLE_RESULT
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: AUDIENCE_MODE_CONFLICT
              required:
                - code
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: CHART_REF_INVALID
                chartId:
                  type: string
              required:
                - code
                - chartId
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: NUMBER_MISMATCH
                beatId:
                  type: string
                display:
                  type: string
                sourceValue:
                  type: number
              required:
                - code
                - beatId
                - display
                - sourceValue
              additionalProperties: false
            - type: object
              properties:
                code:
                  const: OUTPUT_INVARIANT_VIOLATION
                invariant:
                  type: string
              required:
                - code
                - invariant
              additionalProperties: false
      required:
        - storyId
        - mode
        - locale
        - domainProfile
        - format
        - upstreamDigest
        - governingMessage
        - scqa
        - beats
        - caveatsBlock
        - priorBeliefResponses
        - openQuestionsForDecisionOwner
        - omittedResults
        - claimsLedger
        - rendered
      additionalProperties: false
---

# 数据叙事（S172）

> Work Skill · v2 实体编号 S172 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S172-data-storytelling.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个具体问题：「给定已经算好、已经评过级的结果，面对这位读者，应该按什么顺序讲哪几件事，每句话最多能说多重？」

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S172-data-storytelling.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S172-data-storytelling.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：artifact.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`data/skills/analyze/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot`（`instructions/power-bi-report-design-best-practices.instructions.md`，commit `6c4d33b9cfca…`，MIT，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S172 的行；本文件不复述矩阵。
