---
name: decision-brief
version: 1.0.3
capability_id: WX-WORK-S012
metadata:
  work:
    stableId: S012
    domain: "Shared"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - sandbox.exec
      optional: []
    provenance:
      - repo: "adr/madr（`upstream/madr`）"
        path: "template/adr-template.md"
        commit: "ba75bb1b20d42af5746b246ad348c202419ae681"
        license: "MIT"
        strategy: "reference-only"
        copied: false
      - repo: "anthropics/knowledge-work-plugins（`upstream/kwp`）"
        path: "engineering/skills/architecture/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "refoundai/lenny-skills（`upstream/lenny-skills`）"
        path: "skills/high-stakes-decisions/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S012
    inputSchema:
      type: object
      properties:
        mode:
          type: string
          enum:
            - evidence-backed
            - framing-first
            - handoff
        request:
          type: string
          minLength: 1
          maxLength: 2000
        options:
          type: array
          items:
            type: object
            properties:
              optionId:
                type: string
                minLength: 1
                maxLength: 40
              title:
                type: string
                minLength: 1
                maxLength: 80
              description:
                type: string
                maxLength: 600
              isBaseline:
                type: boolean
                default: false
            required:
              - optionId
              - title
            additionalProperties: false
          maxItems: 8
          default: []
        criteria:
          type: array
          items:
            type: object
            properties:
              criterionId:
                type: string
              label:
                type: string
                maxLength: 60
              direction:
                type: string
                enum:
                  - higher-better
                  - lower-better
              measure:
                type: string
                maxLength: 200
              weight:
                type: number
                minimum: 0
                maximum: 1
            required:
              - criterionId
              - label
              - direction
            additionalProperties: false
          maxItems: 6
          default: []
        weightsSource:
          type: string
          enum:
            - decision-owner
            - caller-stated
            - none
          default: none
        hardConstraints:
          type: array
          items:
            type: object
            properties:
              constraintId:
                type: string
              text:
                type: string
                maxLength: 200
              source:
                type: string
                enum:
                  - input
                  - regulation
              regulationRef:
                type: string
              requirementRef:
                type: string
            required:
              - constraintId
              - text
              - source
            additionalProperties: false
            if:
              properties:
                source:
                  const: regulation
            then:
              required:
                - regulationRef
              properties:
                regulationRef:
                  minLength: 1
          default: []
        evidenceReviewReportId:
          type: string
        researchSynthesisId:
          type: string
        riskAssessmentId:
          type: string
        revisionOf:
          type: string
        selectedOptionId:
          type: string
        decisionDeadline:
          type: string
          format: date
        projectId:
          type: string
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
        locale:
          type: string
          enum:
            - zh-CN
            - en-US
          default: zh-CN
        briefProfile:
          type: string
          enum:
            - executive
            - decision-science
            - process-change
            - requirements
        claimedDecisionOwnerUserId:
          type: string
        claimedAudienceUserIds:
          type: array
          items:
            type: string
          maxItems: 50
        claimedGovernanceBody:
          type: string
          enum:
            - individual
            - committee
            - board
            - party-committee-collective
      required:
        - mode
        - request
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: evidence-backed
          then:
            required:
              - evidenceReviewReportId
              - researchSynthesisId
        - if:
            properties:
              mode:
                const: framing-first
          then:
            not:
              required:
                - evidenceReviewReportId
        - if:
            properties:
              mode:
                const: handoff
          then:
            required:
              - revisionOf
              - selectedOptionId
    outputSchema:
      anyOf:
        - type: object
          properties:
            briefId:
              type: string
            mode:
              enum:
                - evidence-backed
                - framing-first
            status:
              enum:
                - ready
                - provisional-pending-risk
                - needs-framing
            briefProfile:
              enum:
                - executive
                - decision-science
                - process-change
                - requirements
            profileSource:
              enum:
                - input
                - digital-human-default
                - fallback
            revisionOf:
              type: string
            decisionQuestion:
              type: string
              maxLength: 200
            decisionScope:
              type: object
              properties:
                includes:
                  type: string
                excludes:
                  type: string
              required:
                - includes
                - excludes
              additionalProperties: false
            decisionDeadline:
              type:
                - string
                - 'null'
            costOfDelay:
              type: string
              minLength: 1
            reversibility:
              type: object
              properties:
                level:
                  enum:
                    - reversible
                    - costly-to-reverse
                    - irreversible
                reason:
                  type: string
              required:
                - level
                - reason
              additionalProperties: false
            governanceBody:
              enum:
                - individual
                - committee
                - board
                - party-committee-collective
            governanceSource:
              enum:
                - org-policy
                - caller-claimed-unverified
                - default-individual
            framingGaps:
              type: array
              items:
                enum:
                  - options
                  - criteria
                  - weights
                  - deadline
            hardConstraints:
              type: array
              items:
                type: object
                properties:
                  constraintId:
                    type: string
                  text:
                    type: string
                  source:
                    enum:
                      - input
                      - org-policy
                      - regulation
                  regulationRef:
                    type: string
                  requirementRef:
                    type: string
                required:
                  - constraintId
                  - text
                  - source
                additionalProperties: false
            demotedConstraints:
              type: array
              items:
                type: object
                properties:
                  constraintId:
                    type: string
                  asCriterionId:
                    type: string
                  reason:
                    const: no-requirement-ref
                required:
                  - constraintId
                  - asCriterionId
                  - reason
                additionalProperties: false
            criteria:
              type: array
              items:
                type: object
                properties:
                  criterionId:
                    type: string
                  label:
                    type: string
                  direction:
                    enum:
                      - higher-better
                      - lower-better
                  measure:
                    type: string
                  weight:
                    type: number
                required:
                  - criterionId
                  - label
                  - direction
                additionalProperties: false
            weightsSource:
              enum:
                - decision-owner
                - caller-stated
                - none
            options:
              type: array
              items:
                type: object
                properties:
                  optionId:
                    type: string
                  title:
                    type: string
                  isBaseline:
                    type: boolean
                  origin:
                    enum:
                      - input
                      - skill-proposed
                  baselineCost:
                    type: string
                  constraintCheck:
                    type: array
                    items:
                      type: object
                      properties:
                        constraintId:
                          type: string
                        satisfied:
                          enum:
                            - true
                            - unknown
                      required:
                        - constraintId
                        - satisfied
                      additionalProperties: false
                  cells:
                    type: array
                    items:
                      type: object
                      properties:
                        criterionId:
                          type: string
                        rating:
                          enum:
                            - better
                            - same
                            - worse
                            - unknown
                        basis:
                          anyOf:
                            - type: object
                              properties:
                                kind:
                                  const: claim
                                claimId:
                                  type: string
                                certainty:
                                  enum:
                                    - high
                                    - moderate
                                    - low
                                    - very-low
                                allowedAssertion:
                                  enum:
                                    - state
                                    - likely
                                    - preliminary
                                    - hypothesis-only
                              required:
                                - kind
                                - claimId
                                - certainty
                                - allowedAssertion
                              additionalProperties: false
                            - type: object
                              properties:
                                kind:
                                  const: finding
                                findingId:
                                  type: string
                                confidence:
                                  enum:
                                    - high
                                    - medium
                                    - low
                              required:
                                - kind
                                - findingId
                                - confidence
                              additionalProperties: false
                            - type: object
                              properties:
                                kind:
                                  const: assumption
                                assumptionId:
                                  type: string
                              required:
                                - kind
                                - assumptionId
                              additionalProperties: false
                            - type: object
                              properties:
                                kind:
                                  const: unknown
                              required:
                                - kind
                              additionalProperties: false
                            - type: object
                              properties:
                                kind:
                                  const: withheld
                                reason:
                                  const: unauthorized
                              required:
                                - kind
                                - reason
                              additionalProperties: false
                        note:
                          type: string
                      required:
                        - criterionId
                        - rating
                        - basis
                        - note
                      additionalProperties: false
                  reviewTrigger:
                    type: object
                    properties:
                      metric:
                        type: string
                      threshold:
                        type: string
                      checkBy:
                        type: string
                    required:
                      - metric
                      - threshold
                      - checkBy
                    additionalProperties: false
                  killCriteria:
                    type: string
                required:
                  - optionId
                  - title
                  - isBaseline
                  - origin
                  - constraintCheck
                  - cells
                  - reviewTrigger
                additionalProperties: false
            screenedOut:
              type: array
              items:
                type: object
                properties:
                  optionId:
                    type: string
                  title:
                    type: string
                  reason:
                    enum:
                      - violates-constraint
                      - dominated
                      - not-exclusive-merged
                  detail:
                    type: string
                required:
                  - optionId
                  - title
                  - reason
                  - detail
                additionalProperties: false
            comparison:
              type: object
              properties:
                result:
                  enum:
                    - dominance
                    - weighted-leader
                    - trade-off
                dominance:
                  type: array
                  items:
                    type: object
                    properties:
                      dominant:
                        type: string
                      dominated:
                        type: string
                    required:
                      - dominant
                      - dominated
                    additionalProperties: false
                sensitivity:
                  type: array
                  items:
                    type: object
                    properties:
                      criterionId:
                        type: string
                      flipPoint:
                        type:
                          - number
                          - 'null'
                      fragile:
                        type: boolean
                    required:
                      - criterionId
                      - flipPoint
                      - fragile
                    additionalProperties: false
                sensitivityComputed:
                  type: boolean
                tradeOffStatement:
                  type: string
              required:
                - result
                - dominance
                - sensitivityComputed
              additionalProperties: false
            assumptions:
              type: array
              items:
                type: object
                properties:
                  assumptionId:
                    type: string
                  text:
                    type: string
                  loadBearing:
                    type: boolean
                  ifFalse:
                    type: string
                  howToTest:
                    type: string
                  testCostOrTime:
                    type: string
                  worthWaiting:
                    type:
                      - boolean
                      - 'null'
                required:
                  - assumptionId
                  - text
                  - loadBearing
                  - worthWaiting
                additionalProperties: false
            recommendation:
              type: object
              properties:
                kind:
                  enum:
                    - recommend
                    - recommend-conditional
                    - defer-for-information
                    - no-recommendation
                optionId:
                  type:
                    - string
                    - 'null'
                condition:
                  type: string
                ceilingApplied:
                  type: object
                  properties:
                    minLoadBearingCertainty:
                      enum:
                        - high
                        - moderate
                        - low
                        - very-low
                        - insufficient
                        - assumption-only
                        - unknown-present
                    reversibility:
                      type: string
                    maxAllowedKind:
                      type: string
                  required:
                    - minLoadBearingCertainty
                    - reversibility
                    - maxAllowedKind
                  additionalProperties: false
                rationale:
                  type: string
              required:
                - kind
                - optionId
                - ceilingApplied
                - rationale
              additionalProperties: false
            strongestCaseAgainst:
              anyOf:
                - type: object
                  properties:
                    optionId:
                      type: string
                    argument:
                      type: string
                  required:
                    - optionId
                    - argument
                  additionalProperties: false
                - type: 'null'
            riskHandoff:
              type: object
              properties:
                riskAssessmentId:
                  type:
                    - string
                    - 'null'
                pending:
                  type: boolean
              required:
                - riskAssessmentId
                - pending
              additionalProperties: false
            decisionRequest:
              type: object
              properties:
                ask:
                  type: string
                decisionOwner:
                  type:
                    - string
                    - 'null'
                ownerNeeded:
                  type: boolean
                authorityNotes:
                  type: array
                  items:
                    type: string
                decisionStatus:
                  const: awaiting-decision
              required:
                - ask
                - decisionOwner
                - ownerNeeded
                - authorityNotes
                - decisionStatus
              additionalProperties: false
            optionCardProjection:
              type: array
              items:
                type: object
                properties:
                  optionId:
                    type: string
                  title:
                    type: string
                  effort:
                    enum:
                      - "\u4F4E"
                      - "\u4E2D"
                      - "\u9AD8"
                  timeToValue:
                    type: string
                  expectedReturn:
                    type: string
                required:
                  - optionId
                  - title
                  - effort
                  - timeToValue
                  - expectedReturn
                additionalProperties: false
            omittedBasis:
              type: array
              items:
                type: object
                properties:
                  optionId:
                    type: string
                  criterionId:
                    type: string
                  reason:
                    enum:
                      - unauthorized
                      - expired
                      - withdrawn
                      - insufficient-certainty
                      - citation-reverify-failed
                required:
                  - optionId
                  - criterionId
                  - reason
                additionalProperties: false
            audienceDigest:
              type: string
            limitations:
              type: array
              items:
                type: string
          required:
            - briefId
            - mode
            - status
            - briefProfile
            - profileSource
            - decisionQuestion
            - decisionScope
            - decisionDeadline
            - costOfDelay
            - reversibility
            - governanceBody
            - governanceSource
            - framingGaps
            - hardConstraints
            - demotedConstraints
            - criteria
            - weightsSource
            - options
            - screenedOut
            - comparison
            - assumptions
            - recommendation
            - strongestCaseAgainst
            - riskHandoff
            - decisionRequest
            - optionCardProjection
            - omittedBasis
            - audienceDigest
            - limitations
          additionalProperties: false
          if:
            properties:
              status:
                const: needs-framing
          then:
            properties:
              framingGaps:
                minItems: 1
        - type: object
          properties:
            briefId:
              type: string
            selectedOptionId:
              type: string
            selectedBy:
              const: choose_execution_option
            interruptRequestId:
              type: string
            reviewTrigger:
              type: object
              properties:
                metric:
                  type: string
                threshold:
                  type: string
                checkBy:
                  type: string
              required:
                - metric
                - threshold
                - checkBy
              additionalProperties: false
            killCriteria:
              type:
                - string
                - 'null'
            carriedAssumptions:
              type: array
              items:
                type: object
                properties:
                  assumptionId:
                    type: string
                  text:
                    type: string
                  howToTest:
                    type: string
                required:
                  - assumptionId
                  - text
                additionalProperties: false
            recommendationWasFollowed:
              type: boolean
          required:
            - briefId
            - selectedOptionId
            - selectedBy
            - interruptRequestId
            - reviewTrigger
            - killCriteria
            - carriedAssumptions
            - recommendationWasFollowed
          additionalProperties: false
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum:
                    - S012_NOT_A_DECISION
                    - S012_OPTIONS_NOT_EXCLUSIVE
                    - S012_TOO_MANY_OPTIONS
                    - S012_WEIGHTS_INVALID
                    - S012_UPSTREAM_MISSING
                    - S012_MODE_MISMATCH
                    - S012_SELECTED_OPTION_NOT_FOUND
                    - S012_SUBJECT_NOT_READABLE
                    - S012_AUTHZ_UNAVAILABLE
                    - S012_INPUT_INVALID
                detail:
                  type: string
                optionIds:
                  type: array
                  items:
                    type: string
                candidates:
                  type: array
                  items:
                    type: string
                screenedOutIds:
                  type: array
                  items:
                    type: string
              required:
                - code
                - detail
              additionalProperties: false
          required:
            - error
          additionalProperties: false
---

# 决策简报（S012）

> Work Skill · v2 实体编号 S012 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S012-decision-brief.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

S012 回答的问题是：「谁要在什么时候、在哪几个互斥方案之间做一个什么样的选择，每个方案凭什么证据好或不好，如果现在就要拍板我们建议哪个、有多大把握，什么信息会改变这个建议」。产出是一份 `DecisionBrief`，交给有权做决定的人。

## 生成建议前核对

逐格核对评分与依据。缺少可引用依据时使用 `rating: unknown` 与 `basis: {kind: unknown}`，两者成对。假设只能引用 `assumptions` 中实际列出的条目，未经证实的假设也不能写成已知事实。

计算建议上限时，只看推荐所依赖的承重依据，取其中最低确定性。把该确定性写入 `recommendation.ceilingApplied.minLoadBearingCertainty`，在同一对象写入 `reversibility` 和按实体文档第 4 节上限表取得的 `maxAllowedKind`。确定性为 high 或 moderate 时均可给直接建议；为 low 时，只有可逆方案可以给直接建议，其余至多给条件建议。承重依据很弱或只有假设时，可逆与高成本可逆均至多给条件建议，不可逆则延后。承重依据未知时，从可逆到不可逆分别至多给条件建议、延后、不给建议。如果有值得等待的承重验证，再把建议压到延后或更弱。

条件建议用 `condition` 点明要核实的承重信息和能改变选择的结果。用 `strongestCaseAgainst` 为仍可行的其他方案写出最强的有据理由，`optionId` 指向该备选。没有上一份简报时省略 `revisionOf`；方案没有停止条件时省略方案内的 `killCriteria`。如果填写这两个字段，用字符串。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S012-decision-brief.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S012-decision-brief.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `adr/madr（`upstream/madr`）`（`template/adr-template.md`，commit `ba75bb1b20d4…`，MIT，策略 reference-only）
- `anthropics/knowledge-work-plugins（`upstream/kwp`）`（`engineering/skills/architecture/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）
- `refoundai/lenny-skills（`upstream/lenny-skills`）`（`skills/high-stakes-decisions/SKILL.md`，commit `13598cc54e09…`，MIT，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S012 的行；本文件不复述矩阵。
