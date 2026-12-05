---
name: product-discovery
version: 1.2.2
capability_id: WX-WORK-S061
metadata:
  work:
    stableId: S061
    domain: "Product & Design"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - skill-artifact.read
      optional:
        - sandbox.exec
    provenance:
      - repo: "RefoundAI/lenny-skills"
        path: "skills/continuous-discovery/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/idea-validation/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/product-brainstorming/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/write-spec/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S061
    inputSchema:
      anyOf:
        - type: object
          properties:
            mode:
              const: plan
            intent:
              type: string
              minLength: 1
              maxLength: 2000
            seedAssumptions:
              type: array
              items:
                type: object
                properties:
                  text:
                    type: string
                  origin:
                    const: stated-by-user
                required:
                  - text
                  - origin
                additionalProperties: false
            contextRefs:
              type: array
              items:
                type: string
            productArea:
              type: string
            market:
              enum:
                - CN
                - US
                - global
            locale:
              enum:
                - zh-CN
                - en-US
            maxTestsPerPlan:
              type: integer
              minimum: 1
              maximum: 5
            priorPlanRef:
              type: object
              properties:
                planId:
                  type: string
                planVersion:
                  type: number
              required:
                - planId
                - planVersion
              additionalProperties: false
          required:
            - mode
            - intent
            - market
            - locale
          additionalProperties: false
        - type: object
          properties:
            mode:
              const: update
            planRef:
              type: object
              properties:
                planId:
                  type: string
                planVersion:
                  type: number
              required:
                - planId
                - planVersion
              additionalProperties: false
            criteriaDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            synthesisRef:
              type: object
              properties:
                skill:
                  const: S063
                synthesisId:
                  type: string
              required:
                - skill
                - synthesisId
              additionalProperties: false
            findingMap:
              type: array
              items:
                type: object
                properties:
                  testId:
                    type: string
                  findingIds:
                    type: array
                    items:
                      type: string
                required:
                  - testId
                  - findingIds
                additionalProperties: false
            externalResults:
              type: array
              items:
                type: object
                properties:
                  taskId:
                    type: string
                  observedRung:
                    enum:
                      - did-now
                      - paid-or-committed
                  value:
                    type: object
                    properties:
                      numerator:
                        type: integer
                        minimum: 0
                      denominator:
                        type: integer
                        minimum: 1
                    required:
                      - numerator
                      - denominator
                    additionalProperties: false
                  approvalRef:
                    type: string
                required:
                  - taskId
                  - observedRung
                  - value
                  - approvalRef
                additionalProperties: false
            locale:
              enum:
                - zh-CN
                - en-US
          required:
            - mode
            - planRef
            - criteriaDigest
            - synthesisRef
            - findingMap
            - locale
          additionalProperties: false
    outputSchema:
      anyOf:
        - type: object
          properties:
            planId:
              type: string
            planVersion:
              type: number
            market:
              enum:
                - CN
                - US
                - global
            locale:
              type: string
            framing:
              type: object
              properties:
                status:
                  enum:
                    - ok
                    - solution-in-disguise
                hiddenNeeds:
                  type: array
                  items:
                    type: string
              required:
                - status
                - hiddenNeeds
              additionalProperties: false
            outcome:
              type: object
              properties:
                status:
                  enum:
                    - anchored
                    - unanchored
                actor:
                  type: string
                behavior:
                  type: string
                direction:
                  enum:
                    - increase
                    - decrease
                costOfInaction:
                  type: string
                openQuestions:
                  type: array
                  items:
                    type: string
              required:
                - status
                - openQuestions
              additionalProperties: false
            candidateSolutions:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  text:
                    type: string
                  fromSolutionInDisguise:
                    type: boolean
                required:
                  - id
                  - text
                  - fromSolutionInDisguise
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
                    maxLength: 200
                  category:
                    enum:
                      - desirability-problem
                      - desirability-solution
                      - viability
                      - feasibility
                      - usability-adoption
                  origin:
                    enum:
                      - stated-by-user
                      - implied-by-intent
                      - org-knowledge
                  contextRef:
                    type: string
                  impactIfWrong:
                    enum:
                      - kills-direction
                      - reshapes
                      - minor
                  evidenceNow:
                    enum:
                      - none
                      - said
                      - did-past
                      - did-now
                      - paid-or-committed
                  selected:
                    type: boolean
                  deferredReason:
                    type: string
                required:
                  - assumptionId
                  - text
                  - category
                  - origin
                  - impactIfWrong
                  - evidenceNow
                  - selected
                additionalProperties: false
                if:
                  properties:
                    origin:
                      const: org-knowledge
                then:
                  required:
                    - contextRef
            tests:
              type: array
              items:
                type: object
                properties:
                  testId:
                    type: string
                  assumptionId:
                    type: string
                  method:
                    enum:
                      - interview-past-behavior
                      - support-ticket-mining
                      - usage-data-query
                      - fake-door
                      - concierge
                      - wizard-of-oz
                      - prototype-usability
                      - pricing-commitment
                  targetRung:
                    enum:
                      - said
                      - did-past
                      - did-now
                      - paid-or-committed
                  pass:
                    type: object
                    properties:
                      metric:
                        enum:
                          - participants
                          - experienceParticipants
                          - independentRootCount
                          - supportingEvidenceCount
                          - externalValue
                      op:
                        enum:
                          - '>='
                          - '>'
                          - <=
                          - <
                      numerator:
                        type: integer
                        minimum: 0
                      denominator:
                        type: integer
                        minimum: 1
                      label:
                        type: string
                        maxLength: 120
                    required:
                      - metric
                      - op
                      - numerator
                      - denominator
                      - label
                    additionalProperties: false
                  fail:
                    type: object
                    properties:
                      metric:
                        enum:
                          - participants
                          - experienceParticipants
                          - independentRootCount
                          - supportingEvidenceCount
                          - externalValue
                      op:
                        enum:
                          - '>='
                          - '>'
                          - <=
                          - <
                      numerator:
                        type: integer
                        minimum: 0
                      denominator:
                        type: integer
                        minimum: 1
                      label:
                        type: string
                        maxLength: 120
                    required:
                      - metric
                      - op
                      - numerator
                      - denominator
                      - label
                    additionalProperties: false
                  minSample:
                    type: object
                    properties:
                      unit:
                        enum:
                          - participants
                          - accounts
                          - events
                      n:
                        type: number
                    required:
                      - unit
                      - n
                    additionalProperties: false
                  evidenceOwner:
                    enum:
                      - S062
                      - S009
                      - external
                  complianceNotes:
                    type: array
                    items:
                      type: string
                required:
                  - testId
                  - assumptionId
                  - method
                  - targetRung
                  - pass
                  - fail
                  - minSample
                  - evidenceOwner
                  - complianceNotes
                additionalProperties: false
            evidenceRequests:
              type: array
              items:
                type: object
                properties:
                  requestId:
                    type: string
                  toSkill:
                    enum:
                      - S062
                      - S009
                  testIds:
                    type: array
                    items:
                      type: string
                  researchQuestion:
                    type: string
                  segmentHint:
                    type: string
                  piplScope:
                    type: object
                    properties:
                      purpose:
                        type: string
                      consentRequired:
                        const: true
                      crossBorder:
                        type: boolean
                    required:
                      - purpose
                      - consentRequired
                      - crossBorder
                    additionalProperties: false
                required:
                  - requestId
                  - toSkill
                  - testIds
                  - researchQuestion
                additionalProperties: false
            externalTasks:
              type: array
              items:
                type: object
                properties:
                  taskId:
                    type: string
                  testId:
                    type: string
                  description:
                    type: string
                  requiresHumanApproval:
                    const: true
                required:
                  - taskId
                  - testId
                  - description
                  - requiresHumanApproval
                additionalProperties: false
            criteriaDigest:
              type: string
              pattern: ^[0-9a-f]{64}$
            amendments:
              type: array
              items:
                type: object
                properties:
                  fromVersion:
                    type: number
                  changed:
                    type: string
                  beforeEvidence:
                    type: boolean
                required:
                  - fromVersion
                  - changed
                  - beforeEvidence
                additionalProperties: false
          required:
            - planId
            - planVersion
            - market
            - locale
            - framing
            - outcome
            - candidateSolutions
            - assumptions
            - tests
            - evidenceRequests
            - externalTasks
            - criteriaDigest
            - amendments
          additionalProperties: false
          allOf:
            - if:
                properties:
                  outcome:
                    properties:
                      status:
                        const: unanchored
              then:
                properties:
                  tests:
                    maxItems: 0
            - if:
                properties:
                  market:
                    enum:
                      - CN
                      - global
              then:
                properties:
                  evidenceRequests:
                    items:
                      required:
                        - piplScope
        - type: object
          properties:
            planId:
              type: string
            planVersion:
              type: number
            synthesisId:
              type: string
            synthesisStatus:
              enum:
                - final
                - provisional
            verdicts:
              type: array
              items:
                type: object
                properties:
                  testId:
                    type: string
                  assumptionId:
                    type: string
                  result:
                    enum:
                      - supported
                      - refuted
                      - inconclusive
                      - untested
                  observedRung:
                    enum:
                      - said
                      - did-past
                      - did-now
                      - paid-or-committed
                  findingIds:
                    type: array
                    items:
                      type: string
                  reason:
                    enum:
                      - met-pass
                      - met-fail
                      - in-band
                      - below-min-sample
                      - rung-too-low
                      - concentrated-source
                      - wish-only
                      - unmapped
                  denominatorMismatch:
                    type: boolean
                required:
                  - testId
                  - assumptionId
                  - result
                  - findingIds
                  - reason
                additionalProperties: false
            limitations:
              type: array
              items:
                const: account-concentration-unchecked
            discoveryState:
              enum:
                - continue
                - continue-provisional
                - pivot
                - stop
                - need-more-evidence
            stateRule:
              enum:
                - 1
                - 2
                - 3
                - 4
            nextEvidenceRequests:
              type: array
              items:
                type: object
                properties:
                  requestId:
                    type: string
                  toSkill:
                    enum:
                      - S062
                      - S009
                  testIds:
                    type: array
                    items:
                      type: string
                  researchQuestion:
                    type: string
                  segmentHint:
                    type: string
                  piplScope:
                    type: object
                    properties:
                      purpose:
                        type: string
                      consentRequired:
                        const: true
                      crossBorder:
                        type: boolean
                    required:
                      - purpose
                      - consentRequired
                      - crossBorder
                    additionalProperties: false
                required:
                  - requestId
                  - toSkill
                  - testIds
                  - researchQuestion
                additionalProperties: false
            unplannedSignals:
              type: array
              items:
                type: object
                properties:
                  findingId:
                    type: string
                  text:
                    type: string
                required:
                  - text
                additionalProperties: false
          required:
            - planId
            - planVersion
            - synthesisId
            - synthesisStatus
            - verdicts
            - limitations
            - discoveryState
            - stateRule
            - nextEvidenceRequests
            - unplannedSignals
          additionalProperties: false
          if:
            properties:
              synthesisStatus:
                const: provisional
          then:
            properties:
              discoveryState:
                not:
                  const: continue
        - type: object
          properties:
            error:
              type: object
              properties:
                code:
                  enum:
                    - CRITERIA_INVALID
                    - EXTERNAL_RESULT_UNVERIFIED
                    - TOO_MANY_ASSUMPTIONS
                    - PLAN_NOT_FOUND
                    - PLAN_VERSION_STALE
                    - CRITERIA_TAMPERED
                    - SYNTHESIS_NOT_FOUND
                    - SYNTHESIS_FORBIDDEN
                    - FINDING_NOT_IN_SYNTHESIS
                    - TEST_NOT_IN_PLAN
                    - CONTEXT_REF_FORBIDDEN
              required: [code]
              additionalProperties: false
          required: [error]
          additionalProperties: false
---

# 产品探索（S061）

> Work Skill · v2 实体编号 S061 · 领域 Product & Design
> 依据 `requirements/work-stack-v2/skills/S061-product-discovery.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

把一个模糊的产品意图变成假设账本 + 探索计划，事先登记检验判据，证据回来后机械改判 supported/refuted/inconclusive。

功能请求若只描述解法，把 `framing.status` 标为 `solution-in-disguise`，将请求原文放入 `candidateSolutions` 并标记 `fromSolutionInDisguise: true`。先写一个描述用户现有操作困难的 `desirability-problem` 假设，再另写一个描述候选解法能否帮助用户的 `desirability-solution` 假设。比如批量邀请的候选解法，对应的问题假设可以是「管理员逐个邀请成员有困难」。只有请求、没有研究或行为材料时，两条假设的 `evidenceNow` 都是 `none`。未验证前不推荐功能。

测试的 `pass` 和 `fail` 都用 `metric`、`op`、`numerator`、`denominator` 和可选的展示 `label`。保持同一指标和分母，两个区间不重叠；其他测试描述留在测试对象自身的字段里。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S061-product-discovery.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S061-product-discovery.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read, skill-artifact.read
- optional：sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
