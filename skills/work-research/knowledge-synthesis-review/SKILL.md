---
name: knowledge-synthesis-review
version: 1.0.1
capability_id: WX-WORK-S169
metadata:
  work:
    stableId: S169
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "enterprise-search/skills/knowledge-synthesis/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/build-evidence-map/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S169
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - integrate-findings
            - structure-evidence
        scope:
          type: object
          properties:
            topic:
              type: string
            researchQuestions:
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
          required:
            - topic
          additionalProperties: false
        domainProfile:
          enum:
            - general
            - clinical
            - learning
        items:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
              origin:
                enum:
                  - finding
                  - reviewed-evidence
                  - direct
              text:
                type: string
              quote:
                type: string
                minLength: 1
                maxLength: 2000
              sourceId:
                type: string
              versionId:
                type: string
              citationAnchor:
                type: string
              sourceKind:
                type: string
              author:
                type: string
              sourceTimestamp:
                type: string
              upstreamRef:
                type: object
                properties:
                  skill:
                    enum:
                      - S063
                      - S171
                  refId:
                    type: string
                required:
                  - skill
                  - refId
                additionalProperties: false
            required:
              - itemId
              - origin
              - text
              - quote
              - sourceId
            additionalProperties: false
          minItems: 1
          maxItems: 500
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
        existingKnowledgeRefs:
          type: array
          items:
            type: object
            properties:
              unitId:
                type: string
              canonicalName:
                type: string
              statement:
                type: string
              state:
                enum:
                  - "\u5F85\u590D\u6838"
                  - "\u88AB\u63A8\u7FFB"
                  - "\u88AB\u64A4\u9500"
                  - "\u88AB\u66FF\u4EE3"
            required:
              - unitId
              - canonicalName
            additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
        jurisdiction:
          enum:
            - CN
            - US
            - other
      required:
        - mode
        - scope
        - items
        - locale
      additionalProperties: false
      allOf:
        - if:
            required:
              - mode
            properties:
              mode:
                const: structure-evidence
          then:
            required:
              - evidenceReviewReport
            properties:
              scope:
                required:
                  - researchQuestions
                properties:
                  researchQuestions:
                    minItems: 1
    outputSchema:
      type: object
      properties:
        mode:
          enum:
            - integrate-findings
            - structure-evidence
        scope:
          type: object
          properties:
            topic:
              type: string
            researchQuestions:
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
          required:
            - topic
          additionalProperties: false
        domainProfile:
          enum:
            - general
            - clinical
            - learning
        profileSource:
          enum:
            - input
            - digital-human-default
            - fallback
        units:
          type: array
          items:
            type: object
            properties:
              unitId:
                type: string
              kind:
                enum:
                  - concept
                  - entity
                  - proposition
                  - learning-objective
              canonicalName:
                type: string
              aliases:
                type: array
                items:
                  type: string
              disambiguationNote:
                type: string
              statement:
                type: string
              provenance:
                type: array
                items:
                  type: object
                  properties:
                    itemId:
                      type: string
                    sourceId:
                      type: string
                    versionId:
                      type: string
                    citationAnchor:
                      type: string
                    quote:
                      type: string
                    provenanceClusterId:
                      type: string
                    sourceTimestamp:
                      type: string
                  required:
                    - itemId
                    - sourceId
                    - quote
                    - provenanceClusterId
                  additionalProperties: false
                minItems: 1
              reconciliation:
                enum:
                  - same-as-existing
                  - extends-existing
                  - contradicts-existing
                  - novel
              existingUnitId:
                type: string
              knowledgeState:
                const: "\u88AB\u66FF\u4EE3"
              clusterId:
                type: string
            required:
              - unitId
              - kind
              - canonicalName
              - aliases
              - provenance
              - clusterId
            additionalProperties: false
            allOf:
              - if:
                  required:
                    - kind
                  properties:
                    kind:
                      const: proposition
                then:
                  required:
                    - statement
        relations:
          type: array
          items:
            type: object
            properties:
              from:
                type: string
              to:
                type: string
              type:
                enum:
                  - refines
                  - part-of
                  - supersedes
                  - contradicts
                  - qualifies
                  - prerequisite-of
                  - same-as-existing
              rationale:
                type: string
            required:
              - from
              - to
              - type
              - rationale
            additionalProperties: false
        clusters:
          type: array
          items:
            type: object
            properties:
              clusterId:
                type: string
              label:
                type: string
              unitIds:
                type: array
                items:
                  type: string
            required:
              - clusterId
              - label
              - unitIds
            additionalProperties: false
        gaps:
          type: array
          items:
            type: object
            properties:
              gapId:
                type: string
              kind:
                enum:
                  - uncovered-rq
                  - single-cluster
                  - ordering-unknown
                  - ambiguous-entity
              questionId:
                type: string
              description:
                type: string
            required:
              - gapId
              - kind
              - description
            additionalProperties: false
        outOfScope:
          type: array
          items:
            type: object
            properties:
              itemId:
                type: string
              reason:
                type: string
            required:
              - itemId
              - reason
            additionalProperties: false
        humanReviewItems:
          type: array
          items:
            type: object
            properties:
              unitId:
                type: string
              existingUnitId:
                type: string
              reason:
                type: string
            required:
              - unitId
              - existingUnitId
              - reason
            additionalProperties: false
        claimsForAudit:
          type: array
          items:
            type: object
            properties:
              claimId:
                type: string
              text:
                type: string
              sourceSpan:
                type: string
            required:
              - claimId
              - text
              - sourceSpan
            additionalProperties: false
        passthrough:
          type: object
          properties:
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
            structureHints:
              type: array
              items:
                type: object
                properties:
                  questionId:
                    type: string
                  clusterIds:
                    type: array
                    items:
                      type: string
                required:
                  - questionId
                  - clusterIds
                additionalProperties: false
          required:
            - evidenceReviewReport
            - structureHints
          additionalProperties: false
        stats:
          type: object
          properties:
            inputItems:
              type: number
            units:
              type: number
            mergedDuplicates:
              type: number
            supersededUnits:
              type: number
          required:
            - inputItems
            - units
            - mergedDuplicates
            - supersededUnits
          additionalProperties: false
      required:
        - mode
        - scope
        - domainProfile
        - profileSource
        - units
        - relations
        - clusters
        - gaps
        - outOfScope
        - humanReviewItems
        - stats
      additionalProperties: false
      allOf:
        - if:
            required:
              - mode
            properties:
              mode:
                const: structure-evidence
          then:
            required:
              - passthrough
        - if:
            required:
              - mode
            properties:
              mode:
                const: integrate-findings
          then:
            properties:
              units:
                items:
                  required:
                    - reconciliation
---

# 知识综合（S169）

> Work Skill · v2 实体编号 S169 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S169-knowledge-synthesis.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

同一件事会以不同的样子出现在多处：会议纪要里一句、邮件里一次确认、文档 v3 里一节，而组织以前的研究也可能早就写过。S169 把这些材料归并成一张结构化知识图（`KnowledgeSynthesisMap`），图里有四样东西：

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S169-knowledge-synthesis.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S169-knowledge-synthesis.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：（见实体文档）
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`enterprise-search/skills/knowledge-synthesis/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `github/awesome-copilot`（`skills/build-evidence-map/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S169 的行；本文件不复述矩阵。
