---
name: competitive-analysis
version: 1.0.3
capability_id: WX-WORK-S008
metadata:
  work:
    stableId: S008
    domain: "Shared"
    riskClass: low
    dependencies:
      required: []
      optional:
        - knowledge.search
        - knowledge.read
        - web.fetch
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "product-management/skills/competitive-brief/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/competitive-intelligence/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "K-Dense-AI/claude-scientific-skills"
        path: "skills/market-research-reports/SKILL.md"
        commit: "49c6e97775eaa18ba791bebe23162a70ae601c18"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/competitive-strategy/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S008
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - landscape
            - feature-parity
            - win-loss
        subject:
          type: object
          properties:
            ourProductId:
              type: string
            decisionContext:
              enum:
                - roadmap-review
                - strategy
                - exec-question
            roadmapThemes:
              type: array
              items:
                type: object
                properties:
                  themeId:
                    type: string
                  text:
                    type: string
                  capabilityHints:
                    type: array
                    items:
                      type: string
                required:
                  - themeId
                  - text
                additionalProperties: false
          required:
            - ourProductId
            - decisionContext
          additionalProperties: false
        comparisonBasis:
          type: object
          properties:
            geography:
              anyOf:
                - const: CN
                - const: US
                - type: string
            segment:
              type: string
            edition:
              type: string
            asOf:
              type: string
          required:
            - geography
            - segment
            - edition
            - asOf
          additionalProperties: false
        competitorsDeclared:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
              aliases:
                type: array
                items:
                  type: string
            required:
              - name
            additionalProperties: false
        evidence:
          type: object
          properties:
            searchLedger:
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
            webSources:
              type: array
              items:
                type: object
                properties:
                  url:
                    type: string
                  retrievedAt:
                    type: string
                  contentHash:
                    type: string
                  excerpt:
                    type: string
                  publishedAt:
                    type: string
                required:
                  - url
                  - retrievedAt
                  - contentHash
                  - excerpt
                additionalProperties: false
            uploads:
              type: array
              items:
                type: object
                properties:
                  fileRef:
                    type: string
                  kind:
                    enum:
                      - deal-export
                      - test-record
                      - analyst-report
                      - other
                required:
                  - fileRef
                  - kind
                additionalProperties: false
            customerResearchRef:
              type: string
          additionalProperties: false
        winLossWindow:
          type: object
          properties:
            from:
              type: string
            to:
              type: string
          required:
            - from
            - to
          additionalProperties: false
        minNForRate:
          type: integer
          minimum: 5
        locale:
          enum:
            - zh-CN
            - en-US
      required:
        - mode
        - subject
        - evidence
        - locale
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: feature-parity
          then:
            properties:
              subject:
                required:
                  - roadmapThemes
                properties:
                  roadmapThemes:
                    minItems: 1
        - if:
            properties:
              mode:
                const: win-loss
          then:
            required:
              - winLossWindow
    outputSchema:
      type: object
      properties:
        analysisId:
          type: string
        mode:
          enum:
            - landscape
            - feature-parity
            - win-loss
        status:
          enum:
            - final
            - provisional
        subject:
          type: object
          properties:
            ourProductId:
              type: string
            decisionContext:
              enum:
                - roadmap-review
                - strategy
                - exec-question
          required:
            - ourProductId
            - decisionContext
          additionalProperties: false
        comparisonBasis:
          type: object
          properties:
            geography:
              type: string
            segment:
              type: string
            edition:
              type: string
            asOf:
              type: string
          required:
            - geography
            - segment
            - edition
            - asOf
          additionalProperties: false
        competitiveSet:
          type: array
          items:
            type: object
            properties:
              competitorId:
                type: string
              name:
                type: string
              tier:
                enum:
                  - direct
                  - indirect
                  - substitute
                  - non-consumption
                  - adjacent
                  - self
              inclusionBasis:
                enum:
                  - customer-named
                  - deal-record
                  - analyst-inferred
                  - self
              inclusionEvidenceIds:
                type: array
                items:
                  type: string
            required:
              - competitorId
              - name
              - tier
              - inclusionBasis
              - inclusionEvidenceIds
            additionalProperties: false
          contains:
            properties:
              tier:
                const: self
        sources:
          type: array
          items:
            type: object
            properties:
              sourceId:
                type: string
              origin:
                enum:
                  - s003-hit
                  - web-fetch
                  - upload
                  - s009-artifact
              ref:
                type: string
              sourceClass:
                enum:
                  - hands-on-test
                  - regulatory-filing
                  - third-party-review
                  - customer-reported
                  - vendor-claim
              acquisitionBasis:
                enum:
                  - public
                  - licensed
                  - customer-shared-with-consent
                  - internal
              retrievedAt:
                type: string
              publishedAt:
                type:
                  - string
                  - 'null'
              contentHash:
                type: string
              serverVerifiedAt:
                type: string
                minLength: 1
            required:
              - sourceId
              - origin
              - ref
              - sourceClass
              - acquisitionBasis
              - retrievedAt
              - publishedAt
              - contentHash
              - serverVerifiedAt
            additionalProperties: false
        capabilities:
          type: array
          items:
            type: object
            properties:
              featureId:
                type: string
              name:
                type: string
              themeId:
                type:
                  - string
                  - 'null'
              attributeClass:
                enum:
                  - feature
                  - pricing
                  - integration
                  - compliance
                  - positioning
            required:
              - featureId
              - name
              - themeId
              - attributeClass
            additionalProperties: false
        matrix:
          type: array
          items:
            type: object
            properties:
              competitorId:
                type: string
              featureId:
                type: string
              status:
                enum:
                  - 'yes'
                  - partial
                  - 'no'
                  - unknown
                  - not-applicable
              evidenceIds:
                type: array
                items:
                  type: string
              strongestSourceClass:
                anyOf:
                  - enum:
                      - hands-on-test
                      - regulatory-filing
                      - third-party-review
                      - customer-reported
                      - vendor-claim
                  - type: 'null'
              explicitUnsupported:
                type: object
                properties:
                  sourceId:
                    type: string
                  quote:
                    type: string
                required:
                  - sourceId
                  - quote
                additionalProperties: false
              observedAt:
                type:
                  - string
                  - 'null'
              stale:
                type: boolean
              geography:
                type: string
              note:
                type: string
                maxLength: 200
            required:
              - competitorId
              - featureId
              - status
              - evidenceIds
              - strongestSourceClass
              - observedAt
              - stale
              - geography
              - note
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    status:
                      enum:
                        - 'yes'
                        - partial
                        - 'no'
                then:
                  properties:
                    evidenceIds:
                      minItems: 1
              - if:
                  properties:
                    status:
                      const: 'no'
                    strongestSourceClass:
                      const: vendor-claim
                then:
                  required:
                    - explicitUnsupported
        positioning:
          type: array
          items:
            type: object
            properties:
              competitorId:
                type: string
              statedCategory:
                type: string
              statedTarget:
                type: string
              statedDifferentiator:
                type: string
              evidenceIds:
                type: array
                items:
                  type: string
            required:
              - competitorId
              - statedCategory
              - statedTarget
              - statedDifferentiator
              - evidenceIds
            additionalProperties: false
        landscapeAxes:
          type: array
          items:
            type: object
            properties:
              axis:
                type: string
              placements:
                type: array
                items:
                  type: object
                  properties:
                    competitorId:
                      type: string
                    position:
                      enum:
                        - low
                        - mid
                        - high
                        - unplaced
                    axisEvidenceIds:
                      type: array
                      items:
                        type: string
                  required:
                    - competitorId
                    - position
                    - axisEvidenceIds
                  additionalProperties: false
            required:
              - axis
              - placements
            additionalProperties: false
        winLoss:
          type: object
          properties:
            window:
              type: object
              properties:
                from:
                  type: string
                to:
                  type: string
              required:
                - from
                - to
              additionalProperties: false
            minNForRate:
              type: number
            byCompetitor:
              type: array
              items:
                type: object
                properties:
                  competitorId:
                    type: string
                  wins:
                    type: number
                  losses:
                    type: number
                  noDecision:
                    type: number
                  n:
                    type: number
                  winRate:
                    type:
                      - number
                      - 'null'
                  reasons:
                    type: array
                    items:
                      type: object
                      properties:
                        code:
                          type: string
                        layer:
                          enum:
                            - product
                            - non-product
                        reportedBy:
                          enum:
                            - customer
                            - sales
                        count:
                          type: number
                        quoteSourceIds:
                          type: array
                          items:
                            type: string
                      required:
                        - code
                        - layer
                        - reportedBy
                        - count
                        - quoteSourceIds
                      additionalProperties: false
                required:
                  - competitorId
                  - wins
                  - losses
                  - noDecision
                  - n
                  - winRate
                  - reasons
                additionalProperties: false
          required:
            - window
            - minNForRate
            - byCompetitor
          additionalProperties: false
        implications:
          type: array
          items:
            type: object
            properties:
              implicationId:
                type: string
              kind:
                enum:
                  - parity-gap
                  - differentiation-hold
                  - threat-watch
                  - unknown-to-resolve
              text:
                type: string
                maxLength: 240
              themeId:
                type:
                  - string
                  - 'null'
              basisCellRefs:
                type: array
                items:
                  type: string
              confidence:
                enum:
                  - high
                  - medium
                  - low
              confidenceCaps:
                type: array
                items:
                  enum:
                    - C1
                    - C2
                    - C3
            required:
              - implicationId
              - kind
              - text
              - themeId
              - basisCellRefs
              - confidence
              - confidenceCaps
            additionalProperties: false
        unknowns:
          type: array
          items:
            type: object
            properties:
              cellRef:
                type: string
              evidenceNeeded:
                type: string
            required:
              - cellRef
              - evidenceNeeded
            additionalProperties: false
        offScopeObservations:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              sourceIds:
                type: array
                items:
                  type: string
            required:
              - text
              - sourceIds
            additionalProperties: false
        inputDigest:
          type: object
          properties:
            sourcesOffered:
              type: number
            sourcesRejected:
              type: array
              items:
                type: object
                properties:
                  ref:
                    type: string
                  code:
                    enum:
                      - INPUT_UNDERDETERMINED
                      - SUBJECT_NOT_RESOLVABLE
                      - SOURCE_NOT_AUTHORIZED
                      - SOURCE_ACQUISITION_REJECTED
                      - WIN_LOSS_SAMPLE_EMPTY
                      - SCHEMA_INVARIANT_VIOLATED
                required:
                  - ref
                  - code
                additionalProperties: false
            droppedOutOfWindow:
              type: number
          required:
            - sourcesOffered
            - sourcesRejected
          additionalProperties: false
        audience:
          const: internal-only
      required:
        - analysisId
        - mode
        - status
        - subject
        - comparisonBasis
        - competitiveSet
        - sources
        - capabilities
        - matrix
        - positioning
        - implications
        - unknowns
        - offScopeObservations
        - inputDigest
        - audience
      additionalProperties: false
---

# 竞品分析（S008）

> Work Skill · v2 实体编号 S008 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S008-competitive-analysis.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

竞争集分层含 non-consumption，按真实体验而非营销话术评级，矩阵单元格状态闭集且非 unknown/NA 必须有证据；输出恒为 internal-only。

先核对比较口径的四项 `geography`、`segment`、`edition`、`asOf`。缺项且无法从本次输入唯一确定时，停止分析并返回业务错误 `{"error":{"code":"INPUT_UNDERDETERMINED"}}`，省略 `matrix`。地区、客群、版本和基准日均不可用默认值补齐。口径齐全后，再按以下规则生成比较结果。

为每个已纳入的竞品与每个待评能力保留一个矩阵格。保留自家产品的输入 ID。由名称派生竞品或能力 ID 时，先做 NFKC、去首尾空白和转小写，再把连续非 ASCII 字母数字字符折叠成一个连字符并去掉首尾连字符。若结果为空，取规范化名称的 SHA-256 十六进制前 16 位。矩阵与缺口记录复用同一 ID。

某格在指定地区、版本和日期下缺少可核验的功能证据时，输出 `status: "unknown"`、`evidenceIds: []`，并用 `competitorId/featureId` 在 `unknowns` 记录需补哪类证据。只有可靠来源明确证实不支持时才用 `no`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S008-competitive-analysis.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S008-competitive-analysis.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：knowledge.search, knowledge.read, web.fetch, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
