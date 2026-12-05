---
name: proposal-builder
version: 1.0.1
capability_id: WX-WORK-S036
metadata:
  work:
    stableId: S036
    domain: "Sales"
    riskClass: low
    dependencies:
      required:
        - "pricebook.read"
      optional:
        - "crm.read"
        - "knowledge.read"
        - "file.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/create-an-asset/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/handle-objection/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S036
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - new-deal
            - expansion
        opportunityId:
          type: string
        accountId:
          type: string
        locale:
          enum:
            - zh-CN
            - en-US
        jurisdiction:
          enum:
            - CN
            - US
        procurementContext:
          enum:
            - commercial
            - cn-public-tender
            - us-federal
            - us-state-local
        requirementsSource:
          type: array
          items:
            anyOf:
              - type: object
                properties:
                  kind:
                    const: rfp-document
                  fileId:
                    type: string
                  fileVersionId:
                    type: string
                required:
                  - kind
                  - fileId
                  - fileVersionId
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: discovery-evidence
                  evidenceRef:
                    type: string
                  quote:
                    type: string
                required:
                  - kind
                  - evidenceRef
                  - quote
                additionalProperties: false
              - type: object
                properties:
                  kind:
                    const: caller-stated
                  text:
                    type: string
                required:
                  - kind
                  - text
                additionalProperties: false
          minItems: 1
        requestedLines:
          type: array
          items:
            type: object
            properties:
              sku:
                type: string
              quantity:
                type: number
                exclusiveMinimum: 0
              requestedNetUnitPrice:
                type: number
              termMonths:
                type: integer
                minimum: 1
                maximum: 60
            required:
              - sku
              - quantity
              - termMonths
            additionalProperties: false
          minItems: 1
        closePlanRef:
          type: object
          properties:
            planId:
              type: string
            version:
              type: number
          required:
            - planId
            - version
          additionalProperties: false
        currentContractRef:
          type: object
          properties:
            contractId:
              type: string
          required:
            - contractId
          additionalProperties: false
        requestedTerms:
          type: array
          items:
            type: object
            properties:
              topic:
                type: string
              text:
                type: string
              sourceRef:
                type: string
            required:
              - topic
              - text
            additionalProperties: false
        roadmapDisclosureApproved:
          type: boolean
        currency:
          type: string
          pattern: ^[A-Z]{3}$
      required:
        - mode
        - opportunityId
        - accountId
        - locale
        - jurisdiction
        - procurementContext
        - requirementsSource
        - requestedLines
        - currency
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        proposalId:
          type: string
        version:
          type: number
        mode:
          enum:
            - new-deal
            - expansion
        inputsDigest:
          type: string
        priceBookVersion:
          anyOf:
            - type: string
            - const: caller-supplied
        discountPolicyVersion:
          anyOf:
            - type: string
            - const: unset
        requirements:
          type: array
          items:
            type: object
            properties:
              reqId:
                type: string
              text:
                type: string
              mandatory:
                type: boolean
              source:
                type: object
                properties:
                  kind:
                    enum:
                      - rfp-document
                      - discovery-evidence
                      - caller-stated
                  ref:
                    type: string
                required:
                  - kind
                  - ref
                additionalProperties: false
              response:
                enum:
                  - comply
                  - partial
                  - roadmap
                  - no-bid
                  - needs-sme
              responseText:
                type: string
              gap:
                type: string
              workaround:
                type: string
              claimIds:
                type: array
                items:
                  type: string
              visibility:
                enum:
                  - customer
                  - internal
            required:
              - reqId
              - text
              - mandatory
              - source
              - response
              - responseText
              - claimIds
              - visibility
            additionalProperties: false
        disqualificationRisks:
          type: array
          items:
            type: object
            properties:
              reqId:
                type: string
              reason:
                type: string
            required:
              - reqId
              - reason
            additionalProperties: false
        scope:
          type: object
          properties:
            inScope:
              type: array
              items:
                type: object
                properties:
                  item:
                    type: string
                  reqIds:
                    type: array
                    items:
                      type: string
                  priceLineIds:
                    type: array
                    items:
                      type: string
                required:
                  - item
                  - reqIds
                  - priceLineIds
                additionalProperties: false
                anyOf:
                  - properties:
                      reqIds:
                        minItems: 1
                  - properties:
                      priceLineIds:
                        minItems: 1
            unmappedScope:
              type: array
              items:
                type: string
            outOfScope:
              type: array
              items:
                type: string
            customerDependencies:
              type: array
              items:
                type: object
                properties:
                  item:
                    type: string
                  neededBy:
                    type: string
                required:
                  - item
                  - neededBy
                additionalProperties: false
          required:
            - inScope
            - unmappedScope
            - outOfScope
            - customerDependencies
          additionalProperties: false
        claims:
          type: array
          items:
            type: object
            properties:
              claimId:
                type: string
              text:
                type: string
              sourceKind:
                enum:
                  - approved-content
                  - customer-evidence
                  - close-plan-point
                  - caller-provided
                  - none
              sourceRef:
                type:
                  - string
                  - 'null'
              sourceVersion:
                type: string
              referenceable:
                type: boolean
              visibility:
                enum:
                  - customer
                  - internal
                  - placeholder
            required:
              - claimId
              - text
              - sourceKind
              - sourceRef
              - visibility
            additionalProperties: false
            if:
              properties:
                sourceKind:
                  enum:
                    - caller-provided
                    - none
            then:
              properties:
                visibility:
                  const: placeholder
        blockedClaims:
          type: array
          items:
            type: object
            properties:
              claimId:
                type: string
              reason:
                enum:
                  - non-referenceable-customer
                  - unapproved-metric
                  - competitor-mention
                  - roadmap-undisclosed
            required:
              - claimId
              - reason
            additionalProperties: false
        pricing:
          type: object
          properties:
            currency:
              type: string
            taxBasis:
              enum:
                - ex-tax
                - tax-inclusive
            lines:
              type: array
              items:
                type: object
                properties:
                  priceLineId:
                    type: string
                  sku:
                    type: string
                  lineKind:
                    enum:
                      - new-sku
                      - quantity-add
                      - upgrade
                      - renewal-carry
                  quantity:
                    type: number
                  unit:
                    type: string
                  listUnitPrice:
                    type: number
                  netUnitPrice:
                    type: number
                  currentUnitPrice:
                    type: number
                  discountPct:
                    type: number
                  termMonths:
                    type: number
                  lineTotal:
                    type: number
                  approvalTier:
                    enum:
                      - none
                      - manager
                      - deal-desk
                      - finance-exec
                      - out-of-policy
                  priceErosion:
                    type: boolean
                required:
                  - priceLineId
                  - sku
                  - quantity
                  - unit
                  - listUnitPrice
                  - netUnitPrice
                  - discountPct
                  - termMonths
                  - lineTotal
                  - approvalTier
                additionalProperties: false
            subtotalExTax:
              type: [number, 'null']
            taxAmount:
              anyOf:
                - type: number
                - const: not-computed
            total:
              type: number
            billingFrequency:
              enum:
                - monthly
                - quarterly
                - annual
                - upfront
            paymentTermsDays:
              type: number
            requiredApprovalTier:
              enum:
                - none
                - manager
                - deal-desk
                - finance-exec
                - out-of-policy
          required:
            - currency
            - taxBasis
            - lines
            - subtotalExTax
            - taxAmount
            - total
            - billingFrequency
            - paymentTermsDays
            - requiredApprovalTier
          additionalProperties: false
        nonStandardTerms:
          type: array
          items:
            type: object
            properties:
              topic:
                type: string
              requested:
                type: string
              standard:
                anyOf:
                  - type: string
                  - const: none-configured
              owner:
                enum:
                  - legal
                  - finance
                  - security
                  - product
              sourceRef:
                type: string
            required:
              - topic
              - requested
              - standard
              - owner
            additionalProperties: false
        validUntil:
          type:
            - string
            - 'null'
        contentOriginatedRequests:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              sourceRef:
                type: string
            required:
              - text
              - sourceRef
            additionalProperties: false
        views:
          type: object
          properties:
            internalView:
              const: all
            customerView:
              type: object
              properties:
                requirementIds:
                  type: array
                  items:
                    type: string
                claimIds:
                  type: array
                  items:
                    type: string
                priceLineIds:
                  type: array
                  items:
                    type: string
                includeTerms:
                  type: boolean
              required:
                - requirementIds
                - claimIds
                - priceLineIds
                - includeTerms
              additionalProperties: false
          required:
            - internalView
            - customerView
          additionalProperties: false
        readiness:
          enum:
            - ready-for-review
            - blocked
        blockers:
          type: array
          items:
            enum:
              - needs-sme
              - out-of-policy-discount
              - valid-until-unset
              - mandatory-not-met
              - placeholder-claims
              - price-book-unverified
        deliveryState:
          const: draft-not-sent
        ok:
          const: false
        error:
          type: object
          properties:
            code:
              enum:
                - S036_INPUT_INVALID
                - S036_SCOPE_FORBIDDEN
                - S036_NO_REQUIREMENTS
                - S036_SKU_UNKNOWN
                - S036_CURRENCY_MISMATCH
                - S036_CONTRACT_BASELINE_UNAVAILABLE
                - S036_DEPENDENCY_UNAVAILABLE
                - S036_INVARIANT_VIOLATION
            retryable:
              type: boolean
            detail:
              type: string
          required: [code, retryable, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - proposalId
            - version
            - mode
            - inputsDigest
            - priceBookVersion
            - discountPolicyVersion
            - requirements
            - disqualificationRisks
            - scope
            - claims
            - blockedClaims
            - pricing
            - nonStandardTerms
            - validUntil
            - contentOriginatedRequests
            - views
            - readiness
            - blockers
            - deliveryState
          not:
            anyOf:
              - required: [ok]
              - required: [error]
        - required: [ok, error]
          maxProperties: 2
      allOf:
        - if:
            required: [priceBookVersion]
            properties:
              priceBookVersion:
                const: caller-supplied
          then:
            properties:
              blockers:
                contains:
                  const: price-book-unverified
        - if:
            required: [pricing]
            properties:
              pricing:
                properties:
                  requiredApprovalTier:
                    const: out-of-policy
          then:
            properties:
              readiness:
                const: blocked
        - if:
            required: [readiness]
            properties:
              readiness:
                const: ready-for-review
          then:
            properties:
              blockers:
                maxItems: 0
---

# 方案/报价构建（S036）

> Work Skill · v2 实体编号 S036 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S036-proposal-builder.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

产品/定价/合规主张只来自组织批准材料，否则标 UNVERIFIED；受众门阻止内部内容进入对外材料；客户侧数字必须挂来源；先出提纲后渲染。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S036-proposal-builder.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S036-proposal-builder.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：pricebook.read
- optional：crm.read、knowledge.read、file.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/create-an-asset/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/handle-objection/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W018 Account Expansion（矩阵第 24 行）。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S036 的行；本文件不复述矩阵。
