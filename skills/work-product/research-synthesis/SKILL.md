---
name: research-synthesis
version: 1.0.3
capability_id: WX-WORK-S063
metadata:
  work:
    stableId: S063
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - sandbox.exec
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/synthesize-research/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "design/skills/research-synthesis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "enterprise-search/skills/knowledge-synthesis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S063
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - reviewed-evidence
            - search-ledger
            - qualitative-corpus
            - capture-batch
        questions:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
              text:
                type: string
            required:
              - questionId
              - text
            additionalProperties: false
        review:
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
        ledger:
          type: object
          properties:
            question:
              type: string
            queryType:
              type: string
              enum:
                - decision
                - status
                - locate
                - who-knows
                - policy
                - timeline
                - exists
            queryTypeInferred:
              type: boolean
            scopeDeclared:
              type: object
              properties:
                scopes:
                  type: array
                  items:
                    type: string
                    enum:
                      - current-files
                      - organization-index
                      - organization-hybrid
                projectIds:
                  type: array
                  items:
                    type: string
                declaredAt:
                  type: string
                  format: date-time
              required:
                - scopes
                - projectIds
                - declaredAt
              additionalProperties: false
            items:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  claimToVerify:
                    type: string
                  queriesRun:
                    type: array
                    items:
                      type: object
                      properties:
                        scope:
                          type: string
                          enum:
                            - current-files
                            - organization-index
                            - organization-hybrid
                        query:
                          type: string
                        variantOf:
                          type: string
                        hitCount:
                          type: integer
                          minimum: 0
                        status:
                          type: string
                          enum:
                            - ok
                            - denied
                            - unavailable
                            - not-configured
                      required:
                        - scope
                        - query
                        - hitCount
                        - status
                      additionalProperties: false
                  status:
                    type: string
                    enum:
                      - answered
                      - conflicting
                      - not-found-in-scope
                      - blocked
                  hits:
                    type: array
                    items:
                      type: object
                      properties:
                        hitId:
                          type: string
                        sourceId:
                          type: string
                        versionId:
                          type: string
                        citationAnchor:
                          type: string
                        accessibleAt:
                          type: string
                          format: date-time
                        sourceTimestamp:
                          type: string
                          format: date-time
                        relation:
                          type: string
                          enum:
                            - supports
                            - contradicts
                            - mentions-only
                            - superseded
                        supersededBy:
                          type: string
                        excerpt:
                          type: string
                          maxLength: 400
                        owner:
                          type: string
                      required:
                        - hitId
                        - sourceId
                        - versionId
                        - citationAnchor
                        - accessibleAt
                        - relation
                        - excerpt
                      additionalProperties: false
                required:
                  - itemId
                  - claimToVerify
                  - queriesRun
                  - status
                  - hits
                additionalProperties: false
              maxItems: 6
            duplicateOf:
              type: array
              items:
                type: object
                properties:
                  sourceId:
                    type: string
                  versionId:
                    type: string
                  similarityReason:
                    type: string
                required:
                  - sourceId
                  - versionId
                  - similarityReason
                additionalProperties: false
            coverageGaps:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  reason:
                    type: string
                    enum:
                      - permission-denied
                      - retrieval-unavailable
                      - scope-not-indexed
                      - hybrid-not-configured
                      - none-in-scope
                  suggestion:
                    type: string
                required:
                  - itemId
                  - reason
                  - suggestion
                additionalProperties: false
            injectionFlags:
              type: array
              items:
                type: object
                properties:
                  hitId:
                    type: string
                  note:
                    type: string
                required:
                  - hitId
                  - note
                additionalProperties: false
          required:
            - question
            - queryType
            - queryTypeInferred
            - scopeDeclared
            - items
            - coverageGaps
            - injectionFlags
          additionalProperties: false
        questionClaimMap:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
              claimIds:
                type: array
                items:
                  type: string
            required:
              - questionId
              - claimIds
            additionalProperties: false
        corpus:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
              sourceVersionId:
                type: string
              participantId:
                type: string
              kind:
                enum:
                  - interview
                  - usability
                  - survey-open
                  - ticket
                  - review
                  - consultation-submission
              segmentsRef:
                type: string
            required:
              - sourceId
              - sourceVersionId
              - kind
              - segmentsRef
            additionalProperties: false
        captureRecords:
          type: array
          items:
            type: object
            properties:
              recordId:
                type: string
              sourceId:
                type: string
              sourceVersionId:
                type: string
              entityRefs:
                type: array
                items:
                  type: string
              observedAt:
                type: string
            required:
              - recordId
              - sourceId
              - sourceVersionId
              - entityRefs
              - observedAt
            additionalProperties: false
        domainProfile:
          enum:
            - general
            - product
            - clinical
            - public-sector
        locale:
          enum:
            - zh-CN
            - en-US
        maxFindingsPerQuestion:
          type: integer
          minimum: 1
          maximum: 5
      required:
        - mode
        - questions
        - locale
      additionalProperties: false
      allOf:
        - if:
            required:
              - mode
            properties:
              mode:
                const: reviewed-evidence
          then:
            required:
              - review
        - if:
            required:
              - mode
            properties:
              mode:
                const: search-ledger
          then:
            required:
              - ledger
        - if:
            required:
              - mode
            properties:
              mode:
                const: qualitative-corpus
          then:
            required:
              - corpus
        - if:
            required:
              - mode
            properties:
              mode:
                const: capture-batch
          then:
            required:
              - captureRecords
        - if:
            not:
              required:
                - mode
              properties:
                mode:
                  const: capture-batch
          then:
            properties:
              questions:
                minItems: 1
    outputSchema:
      type: object
      properties:
        synthesisId:
          type: string
        mode:
          enum:
            - reviewed-evidence
            - search-ledger
            - qualitative-corpus
            - capture-batch
        domainProfile:
          enum:
            - general
            - product
            - clinical
            - public-sector
        locale:
          enum:
            - zh-CN
            - en-US
        status:
          enum:
            - final
            - provisional
        evidenceIdKind:
          enum:
            - s171-evidenceId
            - s003-hitId
            - segmentId
            - recordId
        inputDigest:
          type: object
          properties:
            evidenceCount:
              type: number
            discarded:
              type: object
              properties:
                irrelevant:
                  type: number
                mentionsOnly:
                  type: number
                omitted:
                  type: number
              required:
                - irrelevant
                - mentionsOnly
                - omitted
              additionalProperties: false
            distinctIndependentRoots:
              type: number
            participantCount:
              type: number
            recordCount:
              type: number
          required:
            - evidenceCount
            - discarded
            - distinctIndependentRoots
          additionalProperties: false
        findings:
          type: array
          items:
            type: object
            properties:
              findingId:
                type: string
              questionId:
                type:
                  - string
                  - 'null'
              kind:
                enum:
                  - claim
                  - conflict
                  - theme
                  - knowledge-candidate
              claim:
                type: string
                maxLength: 280
              anchorClaimIds:
                type: array
                items:
                  type: string
              usesPartialVersionOf:
                type: array
                items:
                  type: string
              observation:
                type: string
              interpretation:
                type: object
                properties:
                  text:
                    type: string
                  dependsOn:
                    type: array
                    items:
                      type: string
                required:
                  - text
                  - dependsOn
                additionalProperties: false
              supportingEvidenceIds:
                type: array
                items:
                  type: string
                minItems: 1
              contradictingEvidenceIds:
                type: array
                items:
                  type: string
              independentRootCount:
                type: number
              confidence:
                enum:
                  - high
                  - medium
                  - low
              confidenceTrace:
                type: object
                properties:
                  base:
                    enum:
                      - B-REV
                      - B-CNT
                  baseValue:
                    enum:
                      - high
                      - medium
                      - low
                  capsApplied:
                    type: array
                    items:
                      enum:
                        - X1
                        - X2
                        - X3
                        - X4
                        - X5
                        - X6
                  bindingRule:
                    type: string
                required:
                  - base
                  - baseValue
                  - capsApplied
                  - bindingRule
                additionalProperties: false
              assertionCeiling:
                enum:
                  - state
                  - likely
                  - preliminary
                  - hypothesis-only
              falsifier:
                type: string
              prevalence:
                type: object
                properties:
                  participants:
                    type: number
                  experienceParticipants:
                    type: number
                  of:
                    type: number
                  records:
                    type: number
                required:
                  - participants
                  - experienceParticipants
                  - of
                  - records
                additionalProperties: false
              quotes:
                type: array
                items:
                  type: object
                  properties:
                    segmentId:
                      type: string
                    text:
                      type: string
                    utteranceKind:
                      enum:
                        - experience
                        - wish
                        - opinion
                        - analyst-inference
                  required:
                    - segmentId
                    - text
                    - utteranceKind
                  additionalProperties: false
              negativeCaseSearch:
                type: object
                properties:
                  searched:
                    const: true
                  counterSegmentIds:
                    type: array
                    items:
                      type: string
                required:
                  - searched
                  - counterSegmentIds
                additionalProperties: false
              evidenceGrade:
                type: array
                items:
                  type: string
              captureKind:
                enum:
                  - decision
                  - fact
                  - definition
                  - open-question
              supersedes:
                type: string
            required:
              - findingId
              - questionId
              - kind
              - claim
              - supportingEvidenceIds
              - contradictingEvidenceIds
              - independentRootCount
              - confidence
              - confidenceTrace
              - assertionCeiling
              - falsifier
            additionalProperties: false
            allOf:
              - if:
                  required:
                    - kind
                  properties:
                    kind:
                      const: theme
                then:
                  required:
                    - observation
                    - interpretation
                    - prevalence
        unansweredQuestions:
          type: array
          items:
            type: object
            properties:
              questionId:
                type: string
              why:
                enum:
                  - no_source
                  - access_denied
                  - conflicting
                  - all_irrelevant
                  - insufficient
            required:
              - questionId
              - why
            additionalProperties: false
        offQuestionObservations:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              evidenceIds:
                type: array
                items:
                  type: string
            required:
              - text
              - evidenceIds
            additionalProperties: false
        limitations:
          type: array
          items:
            type: string
      required:
        - synthesisId
        - mode
        - domainProfile
        - locale
        - status
        - evidenceIdKind
        - inputDigest
        - findings
        - unansweredQuestions
        - offQuestionObservations
        - limitations
      additionalProperties: false
      allOf:
        - if:
            required:
              - mode
            properties:
              mode:
                const: reviewed-evidence
          then:
            properties:
              evidenceIdKind:
                const: s171-evidenceId
              findings:
                items:
                  required:
                    - anchorClaimIds
                  properties:
                    anchorClaimIds:
                      minItems: 1
        - if:
            required:
              - mode
            properties:
              mode:
                const: search-ledger
          then:
            properties:
              evidenceIdKind:
                const: s003-hitId
              status:
                const: provisional
        - if:
            required:
              - mode
            properties:
              mode:
                const: qualitative-corpus
          then:
            properties:
              evidenceIdKind:
                const: segmentId
              status:
                const: provisional
        - if:
            required:
              - mode
            properties:
              mode:
                const: capture-batch
          then:
            properties:
              evidenceIdKind:
                const: recordId
              findings:
                items:
                  properties:
                    questionId:
                      type: 'null'
        - if:
            required:
              - domainProfile
            properties:
              domainProfile:
                const: clinical
          then:
            properties:
              findings:
                items:
                  required:
                    - evidenceGrade
---

# 研究综合（S063）

> Work Skill · v2 实体编号 S063 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S063-research-synthesis.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

把已经收集好的一批材料变成少量可逐条追溯的 Finding。每个 Finding 是一句可证伪的陈述，挂着支持与反驳它的证据 id，带一个按确定性算法得出的置信度和措辞上限，并且把「观察」与「解释」分开写。

定性语料按问题组织主题。在同一主题中分别按 `participantId` 去重：`prevalence.participants` 包含所有谈到该主题的人，`experienceParticipants` 仅包含至少有一条亲历片段的人。愿望、看法和分析者推断可以纳入主题观察，不能算成亲历或独立亲历证据。亲历片段与其他片段分开记录；`prevalence.of` 是可读语料的参与者总数，`records` 是匹配的片段数。

在 `inputDigest` 中，`recordCount` 统计输入 `corpus` 中的来源记录条数，`participantCount` 按可读取记录的显式 `participantId` 或已确认映射统计不同参与者。一个人的访谈以不同 `sourceId` 导出两次，计两条来源记录、一个参与者。两次导出也只算同一个人的亲历证据。

定性主题的 `independentRootCount` 等于亲历人数。该人数少于 3 或少于语料参与者总数的四分之一（向上取整）时，按 X4 将置信度限制为 `low`。语料模式保留 `provisional` 状态。没有亲历证据的愿望聚集只能作为后续研究线索。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S063-research-synthesis.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S063-research-synthesis.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`product-management/skills/synthesize-research/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`design/skills/research-synthesis/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）
- `anthropics/knowledge-work-plugins`（`enterprise-search/skills/knowledge-synthesis/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S063 的行；本文件不复述矩阵。
