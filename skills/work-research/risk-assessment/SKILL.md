---
name: risk-assessment
version: 1.0.3
capability_id: WX-WORK-S010
metadata:
  work:
    stableId: S010
    domain: "Shared"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - project.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins（本地克隆 `scratchpad/upstream/kwp`）"
        path: "operations/skills/risk-assessment/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S010
    inputSchema:
      type: object
      properties:
        subjectKind:
          type: string
          enum:
            - findings
            - options
            - plan
            - document
            - deal
            - forecast
            - investment
            - vendor
        subjectRef:
          type: object
          properties:
            evidenceReviewReportId:
              type: string
            artifactId:
              type: string
            projectId:
              type: string
          additionalProperties: false
          anyOf:
            - required:
                - evidenceReviewReportId
              properties:
                evidenceReviewReportId:
                  minLength: 1
            - required:
                - artifactId
              properties:
                artifactId:
                  minLength: 1
            - required:
                - projectId
              properties:
                projectId:
                  minLength: 1
        evidenceReviewReport:
          type: object
          properties:
            mode:
              enum:
                - appraise
                - claim-audit
            evidenceRegime:
              enum:
                - general
                - clinical
                - qualitative
                - investigation
                - claims
                - public-policy
                - esg-disclosure
            regimeSource:
              enum:
                - input
                - digital-human-default
                - fallback
            claims:
              type: array
              items:
                type: object
                properties:
                  claimId:
                    type: string
                  text:
                    type: string
                  claimType:
                    enum:
                      - descriptive
                      - comparative
                      - causal
                      - predictive
                      - normative
                  atomizedFrom:
                    type: string
                  links:
                    type: array
                    items:
                      type: object
                      properties:
                        evidenceId:
                          type: string
                        relation:
                          enum:
                            - supports
                            - contradicts
                            - partial
                            - irrelevant
                        partialSupportedVersion:
                          type: string
                        quote:
                          type: string
                        sourceTier:
                          type: string
                        independenceClusterId:
                          type: string
                      required:
                        - evidenceId
                        - relation
                        - quote
                        - sourceTier
                        - independenceClusterId
                      additionalProperties: false
                      if:
                        properties:
                          relation:
                            const: partial
                      then:
                        required:
                          - partialSupportedVersion
                        properties:
                          partialSupportedVersion:
                            minLength: 1
                  independentSupportCount:
                    type: integer
                    minimum: 0
                  startingCertainty:
                    enum:
                      - high
                      - moderate
                      - low
                      - very-low
                      - insufficient
                  downgrades:
                    type: array
                    items:
                      type: object
                      properties:
                        domain:
                          enum:
                            - risk-of-bias
                            - inconsistency
                            - indirectness
                            - imprecision
                            - staleness
                            - publication-bias
                        levels:
                          enum:
                            - 1
                            - 2
                        reason:
                          type: string
                      required:
                        - domain
                        - levels
                        - reason
                      additionalProperties: false
                  upgrades:
                    type: array
                    items:
                      type: object
                      properties:
                        domain:
                          enum:
                            - large-effect
                            - gradient
                        reason:
                          type: string
                      required:
                        - domain
                        - reason
                      additionalProperties: false
                  causalCapApplied:
                    type: boolean
                  certainty:
                    enum:
                      - high
                      - moderate
                      - low
                      - very-low
                      - insufficient
                  allowedAssertion:
                    enum:
                      - state
                      - likely
                      - preliminary
                      - hypothesis-only
                      - omit
                  overclaim:
                    type: object
                    properties:
                      draftSpan:
                        type: string
                      draftStrength:
                        type: string
                      allowed:
                        type: string
                    required:
                      - draftSpan
                      - draftStrength
                      - allowed
                    additionalProperties: false
                  evidenceNeededToUpgrade:
                    type: string
                required:
                  - claimId
                  - text
                  - claimType
                  - links
                  - independentSupportCount
                  - startingCertainty
                  - downgrades
                  - upgrades
                  - causalCapApplied
                  - certainty
                  - allowedAssertion
                additionalProperties: false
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
            coverage:
              type: array
              items:
                type: object
                properties:
                  sectionId:
                    type: string
                    minLength: 1
                  questionId:
                    type: string
                    minLength: 1
                  status:
                    type: string
                    enum:
                      - answered
                      - weak
                      - missing
                  evidenceIds:
                    type: array
                    items:
                      type: string
                      minLength: 1
                  reasons:
                    type: array
                    items:
                      type: string
                      minLength: 1
                      maxLength: 1000
                    maxItems: 20
                required:
                  - sectionId
                  - questionId
                  - status
                  - evidenceIds
                  - reasons
                additionalProperties: false
            unverifiedAssertions:
              type: array
              items:
                type: object
                properties:
                  claimId:
                    type: string
                  reason:
                    enum:
                      - model-generated
                      - no-source
                      - quote-not-found
                required:
                  - claimId
                  - reason
                additionalProperties: false
            injectionFlags:
              type: array
              items:
                type: object
                properties:
                  evidenceId:
                    type: string
                  note:
                    type: string
                required:
                  - evidenceId
                  - note
                additionalProperties: false
            verdict:
              enum:
                - ready
                - ready-with-caveats
                - needs-more-evidence
            requiredCaveats:
              type: array
              items:
                type: string
          required:
            - mode
            - evidenceRegime
            - regimeSource
            - claims
            - conflicts
            - coverage
            - unverifiedAssertions
            - injectionFlags
            - verdict
            - requiredCaveats
          additionalProperties: false
          allOf:
            - if:
                properties:
                  verdict:
                    const: ready-with-caveats
              then:
                properties:
                  requiredCaveats:
                    minItems: 1
            - if:
                properties:
                  mode:
                    const: appraise
              then:
                properties:
                  claims:
                    items:
                      not:
                        required:
                          - overclaim
        unknowns:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
              why:
                type: string
            required:
              - itemId
              - why
            additionalProperties: false
          default: []
        options:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
              label:
                type: string
                maxLength: 120
            required:
              - optionId
              - label
            additionalProperties: false
          maxItems: 5
        horizon:
          type: string
          minLength: 1
          maxLength: 60
        materialityBasis:
          type: object
          properties:
            metric:
              type: string
            amount:
              type: number
              exclusiveMinimum: 0
            currency:
              type: string
              enum:
                - CNY
                - USD
          required:
            - metric
            - amount
            - currency
          additionalProperties: false
        jurisdictions:
          type: array
          items:
            type: string
            enum:
              - CN
              - US
          minItems: 1
          default:
            - CN
        reassessOf:
          type: string
        maxRisks:
          type: integer
          minimum: 1
          maximum: 15
          default: 10
        claimedAudienceTier:
          type: string
          enum:
            - self
            - team
            - org
            - board
            - regulator
            - external_partner
        requestedStricterAppetite:
          type: boolean
          default: false
      required:
        - subjectKind
        - subjectRef
        - horizon
      additionalProperties: false
      allOf:
        - if:
            properties:
              subjectKind:
                enum:
                  - findings
                  - options
          then:
            required:
              - evidenceReviewReport
        - if:
            properties:
              subjectKind:
                const: options
          then:
            required:
              - options
            properties:
              options:
                minItems: 2
    outputSchema:
      type: object
      properties:
        assessmentId:
          type: string
        subjectKind:
          type: string
        horizon:
          type: string
        appetiteSource:
          type: string
          enum:
            - org-policy
            - platform-default
        audienceTierEcho:
          type:
            - string
            - 'null'
        risks:
          type: array
          items:
            type: object
            properties:
              riskId:
                type: string
              commonCauseClusterId:
                type: string
              cause:
                type: string
                maxLength: 200
              event:
                type: string
                maxLength: 200
              consequence:
                type: string
                maxLength: 200
              category:
                type: string
                enum:
                  - operational
                  - financial
                  - compliance
                  - strategic
                  - reputational
                  - security
                  - safety
                  - epistemic
              appliesToOptionIds:
                type: array
                items:
                  type: string
              likelihood:
                type: string
                enum:
                  - low
                  - medium
                  - high
              likelihoodBasis:
                type: object
                properties:
                  kind:
                    type: string
                    enum:
                      - evidence
                      - base-rate
                      - judgment
                  claimIds:
                    type: array
                    items:
                      type: string
                    default: []
                  baseRate:
                    type: string
                    maxLength: 200
                required:
                  - kind
                additionalProperties: false
              epistemic:
                type: boolean
              severity:
                type: string
                enum:
                  - low
                  - medium
                  - high
              severityByDimension:
                type: object
                additionalProperties:
                  type: string
                  enum:
                    - low
                    - medium
                    - high
                propertyNames:
                  enum:
                    - financial
                    - schedule
                    - regulatory
                    - reputational
                    - safety
                    - data
              severityAnchoring:
                type: string
                enum:
                  - materiality-basis
                  - qualitative
              level:
                type: string
                enum:
                  - low
                  - medium
                  - high
                  - critical
              treatment:
                type: string
                enum:
                  - avoid
                  - reduce
                  - transfer
                  - accept-proposed
              treatmentDetail:
                type: string
                maxLength: 300
              targetLikelihood:
                type: string
                enum:
                  - low
                  - medium
                  - high
              targetSeverity:
                type: string
                enum:
                  - low
                  - medium
                  - high
              triggers:
                type: array
                items:
                  type: object
                  properties:
                    indicator:
                      type: string
                    threshold:
                      type: string
                    cadence:
                      type: string
                      enum:
                        - daily
                        - weekly
                        - monthly
                        - milestone
                  required:
                    - indicator
                    - threshold
                    - cadence
                  additionalProperties: false
              owner:
                type:
                  - string
                  - 'null'
              ownerNeeded:
                type: boolean
              acceptanceAuthority:
                type: string
              status:
                type: string
                const: proposed
              whatWouldChangeIt:
                type: string
                maxLength: 200
              derivedFromSourceIds:
                type: array
                items:
                  type: string
              jurisdictionNotes:
                type: array
                items:
                  type: object
                  properties:
                    jurisdiction:
                      type: string
                      enum:
                        - CN
                        - US
                    note:
                      type: string
                      maxLength: 240
                  required:
                    - jurisdiction
                    - note
                  additionalProperties: false
                default: []
              reassessment:
                type: string
                enum:
                  - new
                  - unchanged
                  - raised
                  - lowered
                  - retired-proposed
                  - materialized
              reassessmentReason:
                type: string
                maxLength: 200
            required:
              - riskId
              - commonCauseClusterId
              - cause
              - event
              - consequence
              - category
              - likelihood
              - likelihoodBasis
              - epistemic
              - severity
              - severityByDimension
              - severityAnchoring
              - level
              - treatment
              - treatmentDetail
              - triggers
              - owner
              - ownerNeeded
              - acceptanceAuthority
              - status
              - whatWouldChangeIt
              - derivedFromSourceIds
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    likelihoodBasis:
                      properties:
                        kind:
                          const: judgment
                then:
                  properties:
                    likelihood:
                      not:
                        const: high
              - if:
                  properties:
                    likelihoodBasis:
                      properties:
                        kind:
                          const: evidence
                then:
                  properties:
                    likelihoodBasis:
                      required:
                        - claimIds
                      properties:
                        claimIds:
                          minItems: 1
              - if:
                  properties:
                    level:
                      enum:
                        - medium
                        - high
                        - critical
                then:
                  properties:
                    triggers:
                      minItems: 1
              - if:
                  properties:
                    owner:
                      type: 'null'
                then:
                  properties:
                    ownerNeeded:
                      const: true
        truncated:
          anyOf:
            - type: object
              properties:
                omittedCount:
                  type: integer
                omittedMaxLevel:
                  type: string
                  enum:
                    - low
                    - medium
              required:
                - omittedCount
                - omittedMaxLevel
              additionalProperties: false
            - type: 'null'
        carriedForward:
          type: array
          items:
            type: object
            properties:
              previousRiskId:
                type: string
              mappedTo:
                type: string
            required:
              - previousRiskId
              - mappedTo
            additionalProperties: false
          default: []
        warnings:
          type: array
          items:
            type: string
            enum:
              - APPETITE_DEFAULTED
              - SEVERITY_QUALITATIVE
              - OWNER_UNRESOLVED
              - EVIDENCE_CERTAINTY_LOW
      required:
        - assessmentId
        - subjectKind
        - horizon
        - appetiteSource
        - audienceTierEcho
        - risks
        - truncated
        - warnings
      additionalProperties: false
---

# 风险评估（S010）

> Work Skill · v2 实体编号 S010 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S010-risk-assessment.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答的问题是：「这件事（结论、计划、合同、交易、供应商、预测）可能在哪里出错、出错了多痛、我们凭什么这么判断、谁该在什么信号出现时动手」。产出是一份风险登记表（`RiskAssessment`）。每条风险都写明：可观察的触发信号、似然与后果的依据、处置提案，以及谁有权接受这条风险。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S010-risk-assessment.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S010-risk-assessment.md` 「输出契约」一节

## 按依据定档

读取本包的 `references/risk-scoring.json`。按 `likelihoodByS171Certainty` 使用内联 S171 报告的最终 `certainty`，包括已记录的发表偏倚降级。高确定性主张须达到表中的独立来源数才可给高似然，未达到时给中档。对已链接的 S171 主张，仅在确定性属于 `epistemicS171Certainties` 时标 `epistemic: true`。发表偏倚已把一条主张降为 low 时，取 low 似然并保留 `epistemic: false`。

分别确定似然和后果。主张已明确量化为 `materialityBasis.metric` 的财务影响比例时，以该比例定财务严重度。默认策略采用表中的比例阈值，两个边界均算中档。有已核实组织策略时使用该策略。证据降级影响似然，已给出的财务影响比例仍须按同一阈值定档。最终等级用 `riskLevelByLikelihoodAndSeverity` 先按似然、再按整体严重度查表。只有同时是认知风险（`epistemic: true`）且整体严重度为 high 时，才把低于 high 的表值提升到 high。

## 依赖（能力分类，ADR-120）

- required：knowledge.read、project.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins（本地克隆 `scratchpad/upstream/kwp`）`（`operations/skills/risk-assessment/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S010 的行；本文件不复述矩阵。
