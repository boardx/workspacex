---
name: scientific-research-planning
version: 1.0.2
capability_id: WX-WORK-S170
metadata:
  work:
    stableId: S170
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional:
        - knowledge.search
    provenance:
      - repo: "K-Dense-AI/claude-scientific-skills（本地 clone：`scratchpad/upstream/claude-scientific-skills`）"
        path: "skills/hypothesis-generation/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins（本地 clone：`scratchpad/upstream/knowledge-work-plugins`）"
        path: "bio-research/skills/scientific-problem-selection/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S170
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - plan
            - amend
        question:
          type: string
          minLength: 1
          maxLength: 3000
        decisionContext:
          type: object
          properties:
            decision:
              type: string
            decisionOwnerRole:
              type: string
            neededBy:
              type: string
              format: date
          required:
            - decision
          additionalProperties: false
        observations:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              sourceId:
                type: string
              versionId:
                type: string
            required:
              - text
            additionalProperties: false
          maxItems: 20
        planningRegime:
          enum:
            - clinical-evidence
            - observational-science
            - organizational
        intendedUse:
          enum:
            - internal-decision
            - medical-affairs
            - protocol-review
            - publication-support
        jurisdiction:
          enum:
            - CN
            - US
            - multi
            - other
        constraints:
          type: object
          properties:
            maxPlanItems:
              type: integer
              minimum: 1
              maximum: 15
            timeWindow:
              type: object
              properties:
                from:
                  type: string
                to:
                  type: string
              additionalProperties: false
            excludedSourceTypes:
              type: array
              items:
                type: string
          additionalProperties: false
        priorPlan:
          type: object
          properties:
            planId:
              type: string
            planVersion:
              type: integer
              minimum: 1
            frozenAt:
              type: string
              format: date-time
            planningRegime:
              enum:
                - clinical-evidence
                - observational-science
                - organizational
            regimeSource:
              enum:
                - input
                - digital-human-default
                - fallback
            jurisdiction:
              enum:
                - CN
                - US
                - multi
                - other
            decisionContext:
              anyOf:
                - type: object
                  properties:
                    decision:
                      type: string
                    neededBy:
                      type: string
                  required:
                    - decision
                  additionalProperties: false
                - type: 'null'
            framing:
              type: object
              properties:
                framework:
                  enum:
                    - PICOT
                    - PECO
                    - org-frame
                slots:
                  type: object
                  additionalProperties:
                    type: string
                openSlots:
                  type: array
                  items:
                    type: string
                finerFlags:
                  type: array
                  items:
                    type: object
                    properties:
                      criterion:
                        enum:
                          - feasible
                          - important
                          - novel
                          - ethical
                      issue:
                        type: string
                    required:
                      - criterion
                      - issue
                    additionalProperties: false
              required:
                - framework
                - slots
                - openSlots
                - finerFlags
              additionalProperties: false
            planItems:
              type: array
              items:
                type: object
                properties:
                  questionId:
                    type: string
                    pattern: ^Q([1-9]|1[0-5])$
                  text:
                    type: string
                    minLength: 1
                  claimType:
                    enum:
                      - descriptive
                      - associational
                      - causal
                      - predictive
                      - mechanistic
                  estimand:
                    type: object
                    properties:
                      population:
                        type: string
                      variable:
                        type: string
                      intercurrentEventStrategy:
                        enum:
                          - treatment-policy
                          - hypothetical
                          - composite
                          - while-on-treatment
                          - principal-stratum
                      summaryMeasure:
                        type: string
                      contrast:
                        type: string
                    required:
                      - population
                      - variable
                      - summaryMeasure
                      - contrast
                    additionalProperties: false
                  hypotheses:
                    type: array
                    items:
                      type: object
                      properties:
                        hypothesisId:
                          type: string
                        statement:
                          type: string
                        isNullOrArtifact:
                          type: boolean
                        discriminatingPrediction:
                          type: string
                        nonDiscriminableWith:
                          type: array
                          items:
                            type: string
                      required:
                        - hypothesisId
                        - statement
                        - isNullOrArtifact
                        - discriminatingPrediction
                      additionalProperties: false
                  minimumEvidenceDesign:
                    type: object
                    properties:
                      design:
                        enum:
                          - systematic-review
                          - rct
                          - quasi-experimental-with-control
                          - cohort
                          - case-control
                          - cross-sectional
                          - case-series
                          - registry
                          - system-record
                          - qualitative
                          - expert-opinion
                      acceptableSubstitutes:
                        type: array
                        items:
                          type: object
                          properties:
                            design:
                              enum:
                                - systematic-review
                                - rct
                                - quasi-experimental-with-control
                                - cohort
                                - case-control
                                - cross-sectional
                                - case-series
                                - registry
                                - system-record
                                - qualitative
                                - expert-opinion
                            consequence:
                              type: string
                          required:
                            - design
                            - consequence
                          additionalProperties: false
                    required:
                      - design
                      - acceptableSubstitutes
                    additionalProperties: false
                  answerCriteria:
                    type: string
                    minLength: 1
                  falsificationCriteria:
                    type: string
                    minLength: 1
                  retrievalDirectives:
                    type: object
                    properties:
                      scopeHint:
                        type: array
                        items:
                          enum:
                            - organization
                            - external-literature
                            - regulatory-registry
                      queries:
                        type: array
                        items:
                          type: string
                      sourceTypesWanted:
                        type: array
                        items:
                          type: string
                      timeWindow:
                        type: object
                        properties:
                          from:
                            type: string
                          to:
                            type: string
                        additionalProperties: false
                      jurisdiction:
                        type: string
                    required:
                      - scopeHint
                      - queries
                      - sourceTypesWanted
                      - jurisdiction
                    additionalProperties: false
                  dependsOn:
                    type: array
                    items:
                      type: string
                  priority:
                    enum:
                      - blocking
                      - core
                      - supporting
                required:
                  - questionId
                  - text
                  - claimType
                  - hypotheses
                  - minimumEvidenceDesign
                  - answerCriteria
                  - falsificationCriteria
                  - retrievalDirectives
                  - dependsOn
                  - priority
                additionalProperties: false
                allOf:
                  - if:
                      required:
                        - claimType
                      properties:
                        claimType:
                          const: causal
                    then:
                      required:
                        - estimand
                  - if:
                      properties:
                        claimType:
                          enum:
                            - causal
                            - mechanistic
                    then:
                      properties:
                        hypotheses:
                          minItems: 2
                          contains:
                            required:
                              - isNullOrArtifact
                            properties:
                              isNullOrArtifact:
                                const: true
              minItems: 1
              maxItems: 15
            criticalAssumptions:
              type: array
              items:
                type: object
                properties:
                  assumption:
                    type: string
                  pWrong:
                    enum:
                      - low
                      - medium
                      - high
                  costIfWrong:
                    enum:
                      - low
                      - medium
                      - high
                  testedBy:
                    type: string
                required:
                  - assumption
                  - pWrong
                  - costIfWrong
                additionalProperties: false
                allOf:
                  - if:
                      properties:
                        pWrong:
                          const: high
                        costIfWrong:
                          const: high
                    then:
                      required:
                        - testedBy
            scopeNotes:
              type: array
              items:
                type: string
            dataSensitivity:
              enum:
                - none
                - confidential
                - personal-health
            deviations:
              type: array
              items:
                type: object
                properties:
                  planItemId:
                    type: string
                  change:
                    type: string
                  reason:
                    type: string
                  triggeredBy:
                    enum:
                      - evidence-gap
                      - scope-change
                      - human-request
                  decidedBy:
                    type: string
                  at:
                    type: string
                required:
                  - planItemId
                  - change
                  - reason
                  - triggeredBy
                  - decidedBy
                  - at
                additionalProperties: false
            guidedPlanProjection:
              type: object
              properties:
                overview:
                  type: string
                  minLength: 1
                  maxLength: 5000
                optimizedQuestion:
                  type: string
                  minLength: 1
                  maxLength: 3000
                tasks:
                  type: array
                  items:
                    type: object
                    properties:
                      sectionId:
                        type: string
                      query:
                        type: string
                        minLength: 1
                        maxLength: 1000
                      title:
                        type: string
                        minLength: 1
                        maxLength: 500
                      objective:
                        type: string
                        minLength: 1
                        maxLength: 2000
                      deliverables:
                        type: array
                        items:
                          type: string
                          minLength: 1
                          maxLength: 1000
                        minItems: 1
                        maxItems: 12
                    required:
                      - sectionId
                      - query
                      - title
                      - objective
                      - deliverables
                    additionalProperties: false
                  minItems: 1
                  maxItems: 60
              required:
                - overview
                - optimizedQuestion
                - tasks
              additionalProperties: false
          required:
            - planId
            - planVersion
            - frozenAt
            - planningRegime
            - regimeSource
            - jurisdiction
            - decisionContext
            - framing
            - planItems
            - criticalAssumptions
            - scopeNotes
            - dataSensitivity
            - deviations
          additionalProperties: false
          allOf:
            - if:
                required:
                  - planningRegime
                properties:
                  planningRegime:
                    const: clinical-evidence
              then:
                properties:
                  planItems:
                    items:
                      if:
                        required:
                          - claimType
                        properties:
                          claimType:
                            const: causal
                      then:
                        properties:
                          estimand:
                            required:
                              - intercurrentEventStrategy
        amendRequest:
          type: object
          properties:
            reason:
              type: string
            triggeredBy:
              enum:
                - evidence-gap
                - scope-change
                - human-request
            gapRefs:
              type: array
              items:
                type: object
                properties:
                  questionId:
                    type: string
                  evidenceNeededToUpgrade:
                    type: string
                required:
                  - questionId
                  - evidenceNeededToUpgrade
                additionalProperties: false
          required:
            - reason
            - triggeredBy
          additionalProperties: false
      required:
        - mode
        - question
      additionalProperties: false
      allOf:
        - if:
            required:
              - mode
            properties:
              mode:
                const: amend
          then:
            required:
              - priorPlan
              - amendRequest
    outputSchema:
      type: object
      properties:
        planId:
          type: string
        planVersion:
          type: integer
          minimum: 1
        frozenAt:
          type: string
          format: date-time
        planningRegime:
          enum:
            - clinical-evidence
            - observational-science
            - organizational
        regimeSource:
          enum:
            - input
            - digital-human-default
            - fallback
        jurisdiction:
          enum:
            - CN
            - US
            - multi
            - other
        decisionContext:
          anyOf:
            - type: object
              properties:
                decision:
                  type: string
                neededBy:
                  type: string
              required:
                - decision
              additionalProperties: false
            - type: 'null'
        framing:
          type: object
          properties:
            framework:
              enum:
                - PICOT
                - PECO
                - org-frame
            slots:
              type: object
              additionalProperties:
                type: string
            openSlots:
              type: array
              items:
                type: string
            finerFlags:
              type: array
              items:
                type: object
                properties:
                  criterion:
                    enum:
                      - feasible
                      - important
                      - novel
                      - ethical
                  issue:
                    type: string
                required:
                  - criterion
                  - issue
                additionalProperties: false
          required:
            - framework
            - slots
            - openSlots
            - finerFlags
          additionalProperties: false
        planItems:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
                pattern: ^Q([1-9]|1[0-5])$
              text:
                type: string
                minLength: 1
              claimType:
                enum:
                  - descriptive
                  - associational
                  - causal
                  - predictive
                  - mechanistic
              estimand:
                type: object
                properties:
                  population:
                    type: string
                  variable:
                    type: string
                  intercurrentEventStrategy:
                    enum:
                      - treatment-policy
                      - hypothetical
                      - composite
                      - while-on-treatment
                      - principal-stratum
                  summaryMeasure:
                    type: string
                  contrast:
                    type: string
                required:
                  - population
                  - variable
                  - summaryMeasure
                  - contrast
                additionalProperties: false
              hypotheses:
                type: array
                items:
                  type: object
                  properties:
                    hypothesisId:
                      type: string
                    statement:
                      type: string
                    isNullOrArtifact:
                      type: boolean
                    discriminatingPrediction:
                      type: string
                    nonDiscriminableWith:
                      type: array
                      items:
                        type: string
                  required:
                    - hypothesisId
                    - statement
                    - isNullOrArtifact
                    - discriminatingPrediction
                  additionalProperties: false
              minimumEvidenceDesign:
                type: object
                properties:
                  design:
                    enum:
                      - systematic-review
                      - rct
                      - quasi-experimental-with-control
                      - cohort
                      - case-control
                      - cross-sectional
                      - case-series
                      - registry
                      - system-record
                      - qualitative
                      - expert-opinion
                  acceptableSubstitutes:
                    type: array
                    items:
                      type: object
                      properties:
                        design:
                          enum:
                            - systematic-review
                            - rct
                            - quasi-experimental-with-control
                            - cohort
                            - case-control
                            - cross-sectional
                            - case-series
                            - registry
                            - system-record
                            - qualitative
                            - expert-opinion
                        consequence:
                          type: string
                      required:
                        - design
                        - consequence
                      additionalProperties: false
                required:
                  - design
                  - acceptableSubstitutes
                additionalProperties: false
              answerCriteria:
                type: string
                minLength: 1
              falsificationCriteria:
                type: string
                minLength: 1
              retrievalDirectives:
                type: object
                properties:
                  scopeHint:
                    type: array
                    items:
                      enum:
                        - organization
                        - external-literature
                        - regulatory-registry
                  queries:
                    type: array
                    items:
                      type: string
                  sourceTypesWanted:
                    type: array
                    items:
                      type: string
                  timeWindow:
                    type: object
                    properties:
                      from:
                        type: string
                      to:
                        type: string
                    additionalProperties: false
                  jurisdiction:
                    type: string
                required:
                  - scopeHint
                  - queries
                  - sourceTypesWanted
                  - jurisdiction
                additionalProperties: false
              dependsOn:
                type: array
                items:
                  type: string
              priority:
                enum:
                  - blocking
                  - core
                  - supporting
            required:
              - questionId
              - text
              - claimType
              - hypotheses
              - minimumEvidenceDesign
              - answerCriteria
              - falsificationCriteria
              - retrievalDirectives
              - dependsOn
              - priority
            additionalProperties: false
            allOf:
              - if:
                  required:
                    - claimType
                  properties:
                    claimType:
                      const: causal
                then:
                  required:
                    - estimand
              - if:
                  properties:
                    claimType:
                      enum:
                        - causal
                        - mechanistic
                then:
                  properties:
                    hypotheses:
                      minItems: 2
                      contains:
                        required:
                          - isNullOrArtifact
                        properties:
                          isNullOrArtifact:
                            const: true
          minItems: 1
          maxItems: 15
        criticalAssumptions:
          type: array
          items:
            type: object
            properties:
              assumption:
                type: string
              pWrong:
                enum:
                  - low
                  - medium
                  - high
              costIfWrong:
                enum:
                  - low
                  - medium
                  - high
              testedBy:
                type: string
            required:
              - assumption
              - pWrong
              - costIfWrong
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    pWrong:
                      const: high
                    costIfWrong:
                      const: high
                then:
                  required:
                    - testedBy
        scopeNotes:
          type: array
          items:
            type: string
        dataSensitivity:
          enum:
            - none
            - confidential
            - personal-health
        deviations:
          type: array
          items:
            type: object
            properties:
              planItemId:
                type: string
              change:
                type: string
              reason:
                type: string
              triggeredBy:
                enum:
                  - evidence-gap
                  - scope-change
                  - human-request
              decidedBy:
                type: string
              at:
                type: string
            required:
              - planItemId
              - change
              - reason
              - triggeredBy
              - decidedBy
              - at
            additionalProperties: false
        guidedPlanProjection:
          type: object
          properties:
            overview:
              type: string
              minLength: 1
              maxLength: 5000
            optimizedQuestion:
              type: string
              minLength: 1
              maxLength: 3000
            tasks:
              type: array
              items:
                type: object
                properties:
                  sectionId:
                    type: string
                  query:
                    type: string
                    minLength: 1
                    maxLength: 1000
                  title:
                    type: string
                    minLength: 1
                    maxLength: 500
                  objective:
                    type: string
                    minLength: 1
                    maxLength: 2000
                  deliverables:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 1000
                    minItems: 1
                    maxItems: 12
                required:
                  - sectionId
                  - query
                  - title
                  - objective
                  - deliverables
                additionalProperties: false
              minItems: 1
              maxItems: 60
          required:
            - overview
            - optimizedQuestion
            - tasks
          additionalProperties: false
      required:
        - planId
        - planVersion
        - frozenAt
        - planningRegime
        - regimeSource
        - jurisdiction
        - decisionContext
        - framing
        - planItems
        - criticalAssumptions
        - scopeNotes
        - dataSensitivity
        - deviations
      additionalProperties: false
      allOf:
        - if:
            required:
              - planningRegime
            properties:
              planningRegime:
                const: clinical-evidence
          then:
            properties:
              planItems:
                items:
                  if:
                    required:
                      - claimType
                    properties:
                      claimType:
                        const: causal
                  then:
                    properties:
                      estimand:
                        required:
                          - intercurrentEventStrategy
---

# 科研规划（S170）

> Work Skill · v2 实体编号 S170 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S170-scientific-research-planning.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答：「在动手找证据之前，这个研究问题应当被拆成哪些可检验的子问题、每个子问题需要什么样的证据才算回答、什么结果会推翻我们的预期？」

## 为组织场景规划因果比较

1. 当 `planningRegime = "organizational"` 时，用 `framing.framework = "org-frame"`，记录待决事项、对象、对照、指标及观察窗口。
2. 对「某项改动是否提高或降低结果」这一类因果问题，若条目预算允许至少两项，先写描述性的 `Q1`，标为 `blocking`，核实是否有同期或可比批次的对照、同口径指标及同一观察窗口。将对照可比性记在 `criticalAssumptions`，`testedBy = "Q1"`。若只能列一项，因果子问题使用 Q1，同时在范围说明里保留未解决的前置条件。
3. 若已列前置核验项，再写因果子问题 `Q2` 并设 `dependsOn = ["Q1"]`。因果子问题记录 `claimType = "causal"`，给出目标效应、最低证据设计和判据。先列拟检验的效应假设，再列零效应、批次差异或测量伪影等可区分的替代解释，至少一项替代解释标记 `isNullOrArtifact = true`。输出符合机器契约的单一 JSON 对象，使用标准 JSON 引号与转义。保留待验证状态。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S170-scientific-research-planning.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S170-scientific-research-planning.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `K-Dense-AI/claude-scientific-skills（本地 clone：`scratchpad/upstream/claude-scientific-skills`）`（`skills/hypothesis-generation/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 adapt）
- `anthropics/knowledge-work-plugins（本地 clone：`scratchpad/upstream/knowledge-work-plugins`）`（`bio-research/skills/scientific-problem-selection/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S170 的行；本文件不复述矩阵。
