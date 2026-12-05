---
name: customer-research
version: 1.0.1
capability_id: WX-WORK-S009
metadata:
  work:
    stableId: S009
    domain: "Shared"
    riskClass: low
    dependencies:
      required:
        - knowledge.read
      optional:
        - transcript.read
        - ticket.read
        - survey.read
        - mail.search
        - crm.read
        - analytics.read
        - web.read
        - sandbox.exec
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "customer-support/skills/customer-research/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/customer-voice/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "RefoundAI/lenny-skills"
        path: "skills/analyzing-user-feedback/SKILL.md"
        commit: "13598cc54e09399bc1bc1398b0fca284110efb2f"
        license: "MIT"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S009
    inputSchema:
      type: object
      properties:
        mode:
          enum:
            - account-dossier
            - voice-corpus
            - demand-check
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
          minItems: 1
        subject:
          anyOf:
            - type: object
              properties:
                kind:
                  const: account
                accountRef:
                  type: string
              required:
                - kind
                - accountRef
              additionalProperties: false
            - type: object
              properties:
                kind:
                  const: segment
                frame:
                  type: object
                  properties:
                    definition:
                      type: string
                    filters:
                      type: array
                      items:
                        type: object
                        properties:
                          field:
                            enum:
                              - plan
                              - region
                              - tenureMonths
                              - industry
                              - lifecycleStage
                          op:
                            enum:
                              - eq
                              - in
                              - gte
                              - lte
                          value:
                            anyOf:
                              - type: string
                              - type: number
                              - type: array
                                items:
                                  type: string
                        required:
                          - field
                          - op
                          - value
                        additionalProperties: false
                    strataKeys:
                      type: array
                      items:
                        enum:
                          - plan
                          - region
                          - tenureMonths
                          - industry
                    selection:
                      anyOf:
                        - const: all
                        - type: object
                          properties:
                            kind:
                              const: most-recent
                            n:
                              type: number
                          required:
                            - kind
                            - n
                          additionalProperties: false
                        - type: object
                          properties:
                            kind:
                              const: stratified
                            perStratum:
                              type: number
                          required:
                            - kind
                            - perStratum
                          additionalProperties: false
                  required:
                    - definition
                    - filters
                    - selection
                  additionalProperties: false
              required:
                - kind
                - frame
              additionalProperties: false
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
        sourceKinds:
          type: array
          items:
            enum:
              - interview
              - call-transcript
              - ticket
              - survey-open
              - email
              - crm-note
              - meeting-note
              - usage
              - public-review
          minItems: 1
        roadmapItems:
          type: array
          items:
            type: object
            properties:
              roadmapItemId:
                type: string
              title:
                type: string
              description:
                type: string
            required:
              - roadmapItemId
              - title
              - description
            additionalProperties: false
        purpose:
          enum:
            - discovery
            - account-planning
            - messaging-language
            - roadmap
        pastedMaterials:
          type: array
          items:
            type: object
            properties:
              name:
                type: string
              text:
                type: string
              declaredSpeaker:
                enum:
                  - customer
                  - internal
                  - unknown
            required:
              - name
              - text
            additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
        maxSegments:
          type: integer
          maximum: 2000
        claimedScope:
          type: object
          properties:
            projectIds:
              type: array
              items:
                type: string
            accountRefs:
              type: array
              items:
                type: string
          additionalProperties: false
      required:
        - mode
        - questions
        - subject
        - window
        - sourceKinds
        - locale
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: account-dossier
          then:
            properties:
              subject:
                properties:
                  kind:
                    const: account
          else:
            properties:
              subject:
                properties:
                  kind:
                    const: segment
        - if:
            properties:
              mode:
                const: demand-check
          then:
            required:
              - roadmapItems
            properties:
              roadmapItems:
                minItems: 1
        - if:
            required:
              - purpose
            properties:
              purpose:
                const: messaging-language
          then:
            properties:
              mode:
                const: voice-corpus
        - if:
            properties:
              mode:
                const: voice-corpus
          then:
            properties:
              sourceKinds:
                not:
                  contains:
                    const: usage
    outputSchema:
      type: object
      properties:
        packId:
          type: string
        status:
          enum:
            - complete
            - partial
            - needs-clarification
            - degraded-consent
        mode:
          enum:
            - account-dossier
            - voice-corpus
            - demand-check
        locale:
          enum:
            - zh-CN
            - en-US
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
        clarification:
          type: object
          properties:
            missing:
              type: array
              items:
                enum:
                  - questions
                  - subject
                  - window
                  - frame
                  - roadmapItems
          required:
            - missing
          additionalProperties: false
        sourceStatus:
          type: array
          items:
            type: object
            properties:
              sourceKind:
                type: string
              state:
                enum:
                  - read
                  - denied
                  - unavailable
                  - not-requested
              readAt:
                type: string
            required:
              - sourceKind
              - state
            additionalProperties: false
        frame:
          anyOf:
            - type: object
              properties:
                definition:
                  type: string
                filters:
                  type: array
                  items:
                    type: object
                    properties:
                      field:
                        enum:
                          - plan
                          - region
                          - tenureMonths
                          - industry
                          - lifecycleStage
                      op:
                        enum:
                          - eq
                          - in
                          - gte
                          - lte
                      value:
                        anyOf:
                          - type: string
                          - type: number
                          - type: array
                            items:
                              type: string
                    required:
                      - field
                      - op
                      - value
                    additionalProperties: false
                strataKeys:
                  type: array
                  items:
                    enum:
                      - plan
                      - region
                      - tenureMonths
                      - industry
                selection:
                  anyOf:
                    - const: all
                    - type: object
                      properties:
                        kind:
                          const: most-recent
                        n:
                          type: number
                      required:
                        - kind
                        - n
                      additionalProperties: false
                    - type: object
                      properties:
                        kind:
                          const: stratified
                        perStratum:
                          type: number
                      required:
                        - kind
                        - perStratum
                      additionalProperties: false
              required:
                - definition
                - filters
                - selection
              additionalProperties: false
            - type: 'null'
        segments:
          type: array
          items:
            type: object
            properties:
              segmentId:
                type: string
              sourceId:
                type: string
              sourceVersionId:
                type: string
              locator:
                type: object
                properties:
                  kind:
                    enum:
                      - timecode
                      - line
                      - field
                  value:
                    type: string
                required:
                  - kind
                  - value
                additionalProperties: false
              text:
                type: string
              evidenceKind:
                enum:
                  - verbatim-spoken
                  - verbatim-written
                  - reported-speech
                  - behavioral
                  - public-review
              speakerSide:
                enum:
                  - customer
                  - internal
                  - unknown
              speakerLabel:
                type: string
              participantId:
                type: string
              accountKey:
                type: string
              questionIds:
                type: array
                items:
                  type: string
              observedAt:
                type: string
              usageBasis:
                enum:
                  - research-consented
                  - marketing-permitted
                  - internal-only
                  - unknown
              supersededBy:
                type: string
              duplicateOf:
                type: string
            required:
              - segmentId
              - sourceId
              - sourceVersionId
              - locator
              - text
              - evidenceKind
              - speakerSide
              - speakerLabel
              - questionIds
              - observedAt
              - usageBasis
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
        counts:
          type: object
          properties:
            participants:
              type: number
            accounts:
              type: number
            records:
              type: number
            unattributedRecords:
              type: number
            reportedOnly:
              type: number
          required:
            - participants
            - accounts
            - records
            - unattributedRecords
            - reportedOnly
          additionalProperties: false
        excluded:
          type: object
          properties:
            virtualInterview:
              type: number
            consentAiDeclined:
              type: number
            consentAiDeclinedSubjectIds:
              type: array
              items:
                type: string
            speakerUnknown:
              type: number
            outOfWindow:
              type: number
            usageBasisBlocked:
              type: number
            duplicates:
              type: number
          required:
            - virtualInterview
            - consentAiDeclined
            - consentAiDeclinedSubjectIds
            - speakerUnknown
            - outOfWindow
            - usageBasisBlocked
            - duplicates
          additionalProperties: false
        coverage:
          type: object
          properties:
            status:
              enum:
                - framed
                - no-frame
            frameAccountCount:
              type:
                - number
                - 'null'
            byStratum:
              type: array
              items:
                type: object
                properties:
                  stratum:
                    type: object
                    additionalProperties:
                      type: string
                  frameAccounts:
                    type:
                      - number
                      - 'null'
                  evidencedAccounts:
                    type: number
                required:
                  - stratum
                  - frameAccounts
                  - evidencedAccounts
                additionalProperties: false
          required:
            - status
            - frameAccountCount
          additionalProperties: false
        concentration:
          type: object
          properties:
            topAccountShare:
              type: number
              minimum: 0
              maximum: 1
            repeatSubmitterShare:
              type: number
              minimum: 0
              maximum: 1
            flag:
              enum:
                - ok
                - dominated
          required:
            - topAccountShare
            - repeatSubmitterShare
            - flag
          additionalProperties: false
        dossier:
          type: object
          properties:
            accountRef:
              type: string
            statedNeeds:
              type: array
              items:
                type: string
            statedPains:
              type: array
              items:
                type: string
            internalReports:
              type: array
              items:
                type: string
            commitments:
              type: array
              items:
                type: object
                properties:
                  commitmentId:
                    type: string
                  text:
                    type: string
                  madeAt:
                    type: string
                  segmentId:
                    type: string
                  status:
                    enum:
                      - evidenced-met
                      - evidenced-open
                      - unknown
                required:
                  - commitmentId
                  - text
                  - madeAt
                  - segmentId
                  - status
                additionalProperties: false
          required:
            - accountRef
            - statedNeeds
            - statedPains
            - internalReports
            - commitments
          additionalProperties: false
        demand:
          type: array
          items:
            type: object
            properties:
              roadmapItemId:
                type: string
              explicitRequestAccounts:
                type: number
              painOnlyAccounts:
                type: number
              counterSignalAccounts:
                type: number
              segmentIds:
                type: array
                items:
                  type: string
              arrBand:
                type:
                  - string
                  - 'null'
              evidenceStatus:
                enum:
                  - found
                  - none-found-in-read-sources
            required:
              - roadmapItemId
              - explicitRequestAccounts
              - painOnlyAccounts
              - counterSignalAccounts
              - segmentIds
              - arrBand
              - evidenceStatus
            additionalProperties: false
        languageBank:
          type: array
          items:
            type: object
            properties:
              phrase:
                type: string
              segmentId:
                type: string
            required:
              - phrase
              - segmentId
            additionalProperties: false
        injectionFlags:
          type: array
          items:
            type: object
            properties:
              segmentId:
                type: string
              excerpt:
                type: string
            required:
              - segmentId
              - excerpt
            additionalProperties: false
        limitations:
          type: array
          items:
            type: string
      required:
        - packId
        - status
        - mode
        - locale
        - window
        - sourceStatus
        - frame
        - segments
        - counts
        - excluded
        - coverage
        - concentration
        - injectionFlags
        - limitations
      additionalProperties: false
      allOf:
        - if:
            properties:
              sourceStatus:
                contains:
                  properties:
                    state:
                      enum:
                        - denied
                        - unavailable
          then:
            properties:
              status:
                not:
                  const: complete
              limitations:
                minItems: 1
        - if:
            properties:
              status:
                const: degraded-consent
          then:
            properties:
              segments:
                maxItems: 0
        - if:
            properties:
              mode:
                const: voice-corpus
          then:
            required:
              - corpus
---

# 客户研究（S009）

> Work Skill · v2 实体编号 S009 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S009-customer-research.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

先判定请求类型与来源分层，只收客户本人说的逐字话，查不到的账户报为缺口而不是「没提到」；不产出结论。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S009-customer-research.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S009-customer-research.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：knowledge.read
- optional：transcript.read, ticket.read, survey.read, mail.search, crm.read, analytics.read, web.read, sandbox.exec
- 完整依赖与授权边界见实体文档对应章节。
