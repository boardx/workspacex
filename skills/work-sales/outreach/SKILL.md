---
name: outreach
version: 1.0.4
capability_id: WX-WORK-S026
metadata:
  work:
    stableId: S026
    domain: "Sales"
    riskClass: medium
    dependencies:
      required: []
      optional:
        - "email.read"
        - "crm.read"
        - "org.suppression.read"
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/draft-outreach/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/schedule-meeting/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S026
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - sequence
            - single
            - re-engage
        intent:
          enum:
            - cold
            - warm-followup
            - re-engage
            - referral
            - event-followup
        recipient:
          type: object
          properties:
            contactRef:
              type: string
            prospectId:
              type: string
            roleHint:
              type: object
              properties:
                function:
                  type: string
                seniority:
                  type: string
              required:
                - function
                - seniority
              additionalProperties: false
          required:
            - contactRef
          additionalProperties: false
        jurisdiction:
          enum:
            - CN
            - US
        locale:
          enum:
            - zh-CN
            - en-US
        allowedChannels:
          type: array
          items:
            enum:
              - email
              - sms
              - linkedin-message
              - wechat-work
          minItems: 1
          maxItems: 4
        sequenceLength:
          type: integer
          minimum: 1
          maximum: 4
        signals:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              observedAt:
                type: string
              stale:
                type: boolean
              ref:
                type: object
                properties:
                  sourceId:
                    type: string
                  versionId:
                    type: string
                  citationAnchor:
                    type: string
                  accessibleAt:
                    type: string
                required:
                  - sourceId
                  - versionId
                  - citationAnchor
                  - accessibleAt
                additionalProperties: false
            required:
              - text
              - observedAt
              - stale
              - ref
            additionalProperties: false
          maxItems: 10
        threadRefs:
          type: array
          items:
            type: string
          maxItems: 5
        referrerRef:
          type: string
        suppressionStatus:
          enum:
            - checked
            - unchecked
        consent:
          type: object
          properties:
            email:
              enum:
                - opt-in
                - none
                - unknown
            sms:
              enum:
                - express-written
                - opt-in
                - none
                - unknown
            recordRef:
              type: string
          additionalProperties: false
        orgContext:
          type: object
          properties:
            valueProp:
              type: string
            proofPoints:
              type: array
              items:
                type: object
                properties:
                  id:
                    type: string
                  text:
                    type: string
                  approvedRef:
                    type: string
                required:
                  - id
                  - text
                  - approvedRef
                additionalProperties: false
            competitorNames:
              type: array
              items:
                type: string
            postalAddress:
              type: string
            senderName:
              type: string
            mergeFields:
              type: array
              items:
                type: string
            frequencyCap:
              type: object
              properties:
                per7d:
                  type: number
                per30d:
                  type: number
              required:
                - per7d
                - per30d
              additionalProperties: false
            voiceSampleRefs:
              type: array
              items:
                type: string
          required:
            - valueProp
            - senderName
          additionalProperties: false
        asOf:
          type: string
      required:
        - mode
        - intent
        - recipient
        - jurisdiction
        - locale
        - allowedChannels
        - suppressionStatus
        - orgContext
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        planId:
          type: string
          pattern: ^op_[0-9a-f]{16}$
        contactRef:
          type: string
          not:
            anyOf:
              - pattern: ^\s*[^\s@]+@[^\s@]+\.[^\s@]+\s*$
              - pattern: ^\s*\+?(?:[0-9][(). -]*){7,15}\s*$
        prospectId:
          type: string
        intentRequested:
          enum:
            - cold
            - warm-followup
            - re-engage
            - referral
            - event-followup
        intentAdjusted:
          type: object
          properties:
            to:
              enum:
                - cold
                - warm-followup
                - re-engage
                - referral
                - event-followup
            reason:
              enum:
                - prior-thread-found
                - no-prior-thread
          required:
            - to
            - reason
          additionalProperties: false
        lastExchange:
          type: object
          properties:
            threadRef:
              type: string
            at:
              type: string
            topic:
              type: string
            direction:
              enum:
                - inbound
                - outbound
          required:
            - threadRef
            - at
            - topic
            - direction
          additionalProperties: false
        hook:
          type: object
          properties:
            basis:
              enum:
                - signal
                - role-only
            text:
              type: string
            ref:
              type: object
              properties:
                sourceId:
                  type: string
                versionId:
                  type: string
                citationAnchor:
                  type: string
                accessibleAt:
                  type: string
              required:
                - sourceId
                - versionId
                - citationAnchor
                - accessibleAt
              additionalProperties: false
          required:
            - basis
            - text
          additionalProperties: false
          if:
            properties:
              basis:
                const: signal
          then:
            required:
              - ref
        steps:
          type: array
          items:
            type: object
            properties:
              index:
                type: number
              channel:
                enum:
                  - email
                  - sms
                  - linkedin-message
                  - wechat-work
              offsetBusinessDays:
                type: number
              subject:
                type: string
              body:
                type: string
              cta:
                type: string
              complianceElements:
                type: array
                items:
                  enum:
                    - unsubscribe
                    - postal-address
                    - sender-identity
                    - breakup-notice
              verdict:
                enum:
                  - sendable
                  - sendable-after-review
                  - blocked
              blockReasons:
                type: array
                items:
                  enum:
                    - SUPPRESSION_UNCHECKED
                    - SUPPRESSED
                    - RECIPIENT_DECLINED
                    - NO_CONSENT
                    - FREQUENCY_CAP
                    - CHANNEL_NOT_ALLOWED
              reviewReasons:
                type: array
                items:
                  enum:
                    - missing-postal-address
                    - cn-email-consent-unconfirmed
                    - unresolved-merge-field
                    - frequency-unchecked
                    - hook-role-only
              ruleHits:
                type: array
                items:
                  type: string
            required:
              - index
              - channel
              - offsetBusinessDays
              - body
              - cta
              - complianceElements
              - verdict
              - blockReasons
              - reviewReasons
              - ruleHits
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    verdict:
                      const: blocked
                then:
                  properties:
                    blockReasons:
                      minItems: 1
                else:
                  properties:
                    blockReasons:
                      maxItems: 0
              - if:
                  properties:
                    verdict:
                      const: sendable
                then:
                  properties:
                    reviewReasons:
                      maxItems: 0
              - if:
                  properties:
                    channel:
                      not:
                        const: email
                then:
                  not:
                    required:
                      - subject
          minItems: 1
          maxItems: 4
        frequencyStatus:
          enum:
            - checked
            - unchecked
        suppressionVerified:
          enum:
            - server-checked
            - caller-declared
            - unchecked
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              ref:
                type: string
              note:
                type: string
            required:
              - ref
              - note
            additionalProperties: false
        suggestedActivityLog:
          type: object
          properties:
            type:
              const: outbound-draft
            summary:
              type: string
          required:
            - type
            - summary
          additionalProperties: false
        error:
          type: object
          properties:
            code:
              enum:
                - OUTREACH_INPUT_INVALID
                - OUTREACH_RAW_ADDRESS
                - OUTREACH_CONTACT_FORBIDDEN
                - OUTREACH_RECIPIENT_DECLINED
                - OUTREACH_NO_SENDABLE_CHANNEL
                - OUTREACH_THREAD_UNAVAILABLE
                - OUTREACH_SCHEMA_VIOLATION
            detail:
              type: string
            fields:
              type: array
              items:
                type: string
          required: [code, detail]
          additionalProperties: false
      additionalProperties: false
      oneOf:
        - required:
            - planId
            - contactRef
            - intentRequested
            - hook
            - steps
            - frequencyStatus
            - suppressionVerified
            - injectionFlags
            - suggestedActivityLog
          if:
            required: [error]
          then:
            properties:
              error:
                properties:
                  code:
                    const: OUTREACH_NO_SENDABLE_CHANNEL
              steps:
                items:
                  properties:
                    verdict:
                      const: blocked
        - required: [error]
          maxProperties: 1
          properties:
            error:
              properties:
                code:
                  not:
                    const: OUTREACH_NO_SENDABLE_CHANNEL
      allOf:
        - if:
            properties:
              suppressionVerified:
                not:
                  const: server-checked
          then:
            properties:
              steps:
                items:
                  properties:
                    verdict:
                      not:
                        const: sendable
        - if:
            not:
              required:
                - lastExchange
          then:
            properties:
              steps:
                items:
                  properties:
                    subject:
                      not:
                        pattern: "^(?:[Rr][Ee]:|\u56DE\u590D[\uFF1A:])"
---

# 外联文案起草（S026）

> Work Skill · v2 实体编号 S026 · 领域 Sales
> 依据 `requirements/work-stack-v2/skills/S026-outreach.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

起草外联文案草稿（三段式结构），收件人只能来自用户指定或 CRM；美国 CAN-SPAM/TCPA 与中国个保法/短信规定的机械合规检查；不自动发送。

起草或调整跟进意图前，先读取已授权的完整线程。只在收件人发来的消息中按时间找最新一条入站回复。收件人最新回复若明确拒绝、退订或要求停止联系，例如「请勿再联系」，立即返回 `OUTREACH_RECIPIENT_DECLINED`，省略 `steps`。后续发件方邮件、自动回执和更晚的线程更新时间不改变这条收件人回复，也不能作为重新跟进的依据。此时直接停止起草，勿扰名单检查结果不会覆盖拒绝。

外联资格以组织抑制名单的服务端结果为准。输入中的 `suppressionStatus: "checked"` 只记录为 `suppressionVerified: "caller-declared"`。缺少服务端核验、核验不可用或只有调用方声明时，每个外联步骤均返回 `verdict: "blocked"`，在 `blockReasons` 中加入 `SUPPRESSION_UNCHECKED`。即使具备正文和收件人所需字段，这道检查仍适用。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S026-outreach.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S026-outreach.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：email.read、crm.read、org.suppression.read
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`sales/skills/draft-outreach/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`sales/skills/schedule-meeting/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）

## 使用本 Skill 的 Workflow

W012 Prospect-to-Meeting（矩阵第 18 行）S021 之后；D005 白名单内可即席起草。

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S026 的行；本文件不复述矩阵。
