---
name: evidence-review
version: 1.0.3
capability_id: WX-WORK-S171
metadata:
  work:
    stableId: S171
    domain: "Research"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
        - sandbox.exec
      optional:
        - knowledge.search
    provenance:
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/scientific-critical-thinking/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "data/skills/validate-data/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S171
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - appraise
            - claim-audit
        claims:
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
            additionalProperties: false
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
        evidence:
          type: array
          items:
            type: object
            properties:
              evidenceId:
                type: string
              sourceId:
                type: string
              versionId:
                type: string
              citationAnchor:
                type: string
              quote:
                type: string
                maxLength: 2000
              retrievedAt:
                type: string
              accessibleAt:
                type: string
              sourceKind:
                type: string
              sourceTimestamp:
                type: string
              upstreamRelation:
                enum:
                  - supports
                  - contradicts
                  - mentions-only
                  - superseded
            required:
              - evidenceId
              - sourceId
              - quote
              - retrievedAt
            additionalProperties: false
        evidenceRegime:
          enum:
            - general
            - clinical
            - qualitative
            - investigation
            - claims
            - public-policy
            - esg-disclosure
        jurisdiction:
          enum:
            - CN
            - US
            - other
        draftText:
          type: string
      required:
        - mode
        - evidence
      additionalProperties: false
      if:
        properties:
          mode:
            const: claim-audit
      then:
        required:
          - claims
    outputSchema:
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
---

# 证据评审（S171）

> Work Skill · v2 实体编号 S171 · 领域 Research
> 依据 `requirements/work-stack-v2/skills/S171-evidence-review.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

回答一个具体问题：「这组证据能把这条主张撑到什么程度？」——对每条主张（claim）逐一给出：哪些证据真的支持、哪些反驳、每条证据自身可信度如何、合在一起的证据确定性等级是多少、以及按这个等级最多允许用什么措辞写进下游报告/建议。

## 企业证据评审

- `claims` 为空时，从 `researchQuestions` 生成待评审的原子主张。问题若同时询问变化和原因，先输出由原始记录支持的描述性观察，紧接着输出待检验的因果主张。每条研究问题只生成回答它所需的主张。外围线索保留在该因果主张的证据链接里，不另起主张。描述性主张只写记录核实的范围、时间与变化，不为缺失的量补值。
- 逐字核对每条输入引文，并按它实际支持的主张关联。在企业通用阶梯中，原始系统记录评级为 E-A，二手周报为 E-D。企业系统原始记录可支撑对对应时段与范围的描述。在无明确降级依据时，直接匹配的原始系统记录使用高确定性。上下文转述仅部分支持所指向的背景，保留弱化后的具体描述。
- 两条转述如果追溯到同一原始记录，各保留原 `evidenceId` 和引文，复用一个 `independenceClusterId`，计算独立支持数时，仅对 relation 为 supports 的链接按簇去重。只有 partial 的主张对应 0 个独立支持簇。因果主张缺少可比较的对照或反事实时，把 `causalCapApplied` 标为 true，将确定性限制在 low 或更低。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S171-evidence-review.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S171-evidence-review.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read、sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `K-Dense-AI/claude-scientific-skills`（`skills/scientific-critical-thinking/SKILL.md`，commit `49c6e97775ea…`，MIT，策略 adapt）
- `anthropics/knowledge-work-plugins`（`data/skills/validate-data/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S171 的行；本文件不复述矩阵。
