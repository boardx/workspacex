---
name: meeting-summary
version: 2.0.1
capability_id: WX-WORK-S006
metadata:
  work:
    stableId: S006
    domain: "Shared"
    riskClass: low
    dependencies:
      required: []
      optional:
        - recording.read
        - knowledge.read
        - audio.transcribe
        - calendar.read
    provenance:
      - repo: "WorkspaceX"
        path: "skills/standard-audio/meeting-minutes/SKILL.md"
        commit: "30c1c4332025151610502988b0379b95ff7298c7"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/meeting-minutes/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "sales/skills/call-summary/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S006
    inputSchema:
      type: object
      properties:
        material:
          anyOf:
            - type: object
              properties:
                kind:
                  const: recording-session
                sessionId:
                  type: string
              required:
                - kind
                - sessionId
              additionalProperties: false
            - type: object
              properties:
                kind:
                  const: attachment-transcript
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
                  const: notes
                fileId:
                  type: string
                fileVersionId:
                  type: string
              required:
                - kind
                - fileId
                - fileVersionId
              additionalProperties: false
        meeting:
          type: object
          properties:
            title:
              type: string
            scheduledStart:
              type: string
            durationMin:
              type: number
            organizerPrincipalId:
              type: string
            attendeePrincipalIds:
              type: array
              items:
                type: string
            agenda:
              type: array
              items:
                type: object
                properties:
                  itemId:
                    type: string
                  title:
                    type: string
                required:
                  - itemId
                  - title
                additionalProperties: false
            meetingType:
              enum:
                - internal-working
                - customer-external
                - board-or-committee
                - project-review
          additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
        jurisdiction:
          enum:
            - CN
            - US
        maxDurationMin:
          type: integer
          minimum: 1
          maximum: 120
      required:
        - material
        - locale
      additionalProperties: false
    outputSchema:
      type: object
      properties:
        recordId:
          type: string
        materialRef:
          type: object
          properties:
            kind:
              enum:
                - recording-session
                - attachment-transcript
                - notes
            sessionId:
              type: string
            fileId:
              type: string
            fileVersionId:
              type: string
            contentDigest:
              type: string
          required:
            - kind
            - contentDigest
          additionalProperties: false
          if:
            properties:
              kind:
                const: recording-session
          then:
            required:
              - sessionId
          else:
            required:
              - fileId
              - fileVersionId
        metadata:
          type: object
          properties:
            title:
              anyOf:
                - type: string
                - const: unknown
            heldAt:
              anyOf:
                - type: string
                - const: unknown
            durationMin:
              anyOf:
                - type: number
                - const: unknown
            organizer:
              anyOf:
                - type: object
                  properties:
                    id:
                      type: string
                  required:
                    - id
                  additionalProperties: false
                - const: unknown
            attendees:
              type: array
              items:
                type: object
                properties:
                  ref:
                    anyOf:
                      - type: object
                        properties:
                          id:
                            type: string
                        required:
                          - id
                        additionalProperties: false
                      - type: object
                        properties:
                          speakerChannelId:
                            type: string
                        required:
                          - speakerChannelId
                        additionalProperties: false
                  basis:
                    enum:
                      - server-verified
                      - caller-declared
                      - heard-in-audio
                required:
                  - ref
                  - basis
                additionalProperties: false
            agendaSource:
              enum:
                - provided
                - inferred
                - none
            meetingType:
              enum:
                - internal-working
                - customer-external
                - board-or-committee
                - project-review
                - unknown
          required:
            - title
            - heldAt
            - durationMin
            - organizer
            - attendees
            - agendaSource
            - meetingType
          additionalProperties: false
        coverage:
          type: object
          properties:
            totalSegments:
              type: number
            citableSegments:
              type: number
            excludedSegments:
              type: array
              items:
                type: object
                properties:
                  code:
                    enum:
                      - SEGMENT_PARTIAL_NOT_CITABLE
                      - SEGMENT_PENDING_MANUAL_NOT_CITABLE
                      - SEGMENT_DISPUTED_NOT_CITABLE
                      - SEGMENT_LOW_CONFIDENCE_NOT_CITABLE
                  count:
                    type: number
                required:
                  - code
                  - count
                additionalProperties: false
            unassignedSpeakerChannels:
              type: array
              items:
                type: string
          required:
            - totalSegments
            - citableSegments
            - excludedSegments
            - unassignedSpeakerChannels
          additionalProperties: false
        summary:
          type: array
          items:
            type: object
            properties:
              sentence:
                type: string
              evidenceRefs:
                type: array
                items:
                  type: string
            required:
              - sentence
              - evidenceRefs
            additionalProperties: false
          maxItems: 5
        topics:
          type: array
          items:
            type: object
            properties:
              topicId:
                type: string
              agendaItemId:
                type:
                  - string
                  - 'null'
              title:
                type: string
              notes:
                type: array
                items:
                  type: string
              evidenceRefs:
                type: array
                items:
                  type: string
            required:
              - topicId
              - agendaItemId
              - title
              - notes
              - evidenceRefs
            additionalProperties: false
        decisions:
          type: array
          items:
            type: object
            properties:
              decisionId:
                type: string
              statement:
                type: string
              decisionState:
                enum:
                  - confirmed
                  - proposed
                  - conditional
                  - deferred
                  - rejected
                  - reversed
                  - recorded-in-notes
              condition:
                type: string
              supersedes:
                type: string
              decidedBy:
                type: object
                properties:
                  ref:
                    anyOf:
                      - type: object
                        properties:
                          id:
                            type: string
                        required:
                          - id
                        additionalProperties: false
                      - type: object
                        properties:
                          speakerChannelId:
                            type: string
                        required:
                          - speakerChannelId
                        additionalProperties: false
                      - const: group
                      - const: unknown
                  speakerResolved:
                    type: boolean
                required:
                  - ref
                  - speakerResolved
                additionalProperties: false
                if:
                  properties:
                    speakerResolved:
                      const: false
                then:
                  properties:
                    ref:
                      not:
                        type: object
                        required:
                          - id
              rationale:
                type: string
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - segment
                        - notes-line
                    id:
                      type: string
                    quote:
                      type: string
                  required:
                    - kind
                    - id
                    - quote
                  additionalProperties: false
                minItems: 1
            required:
              - decisionId
              - statement
              - decisionState
              - decidedBy
              - evidence
            additionalProperties: false
            allOf:
              - if:
                  properties:
                    decisionState:
                      const: conditional
                then:
                  required:
                    - condition
              - if:
                  properties:
                    decisionState:
                      const: reversed
                then:
                  required:
                    - supersedes
        commitmentCandidates:
          type: array
          items:
            type: object
            properties:
              candidateId:
                type: string
              utterance:
                type: string
              committer:
                type: object
                properties:
                  ref:
                    anyOf:
                      - type: object
                        properties:
                          id:
                            type: string
                        required:
                          - id
                        additionalProperties: false
                      - type: object
                        properties:
                          speakerChannelId:
                            type: string
                        required:
                          - speakerChannelId
                        additionalProperties: false
                      - const: unknown
                  speakerResolved:
                    type: boolean
                required:
                  - ref
                  - speakerResolved
                additionalProperties: false
              side:
                enum:
                  - us
                  - them
                  - unknown
              dueAsStated:
                type:
                  - string
                  - 'null'
              relatedDecisionId:
                type: string
              evidence:
                type: array
                items:
                  type: object
                  properties:
                    kind:
                      enum:
                        - segment
                        - notes-line
                    id:
                      type: string
                  required:
                    - kind
                    - id
                  additionalProperties: false
                minItems: 1
            required:
              - candidateId
              - utterance
              - committer
              - side
              - dueAsStated
              - evidence
            additionalProperties: false
        unresolvedItems:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              reason:
                enum:
                  - deferred
                  - no-committer
                  - evidence-not-citable
                  - conflicting-statements
                  - open-question
              evidenceRefs:
                type: array
                items:
                  type: string
            required:
              - text
              - reason
              - evidenceRefs
            additionalProperties: false
        contentOriginatedRequests:
          type: array
          items:
            type: object
            properties:
              text:
                type: string
              evidenceRefs:
                type: array
                items:
                  type: string
            required:
              - text
              - evidenceRefs
            additionalProperties: false
        sensitivityFlags:
          type: array
          items:
            enum:
              - possible-privileged
              - hr-personnel
              - possible-mnpi
              - external-attendees
        distributionHint:
          enum:
            - author-only
            - attendees
        deliveryState:
          const: draft-not-sent
      required:
        - recordId
        - materialRef
        - metadata
        - coverage
        - summary
        - topics
        - decisions
        - commitmentCandidates
        - unresolvedItems
        - contentOriginatedRequests
        - sensitivityFlags
        - distributionHint
        - deliveryState
      additionalProperties: false
      allOf:
        - if:
            properties:
              materialRef:
                properties:
                  kind:
                    const: notes
          then:
            properties:
              decisions:
                items:
                  properties:
                    decisionState:
                      not:
                        const: confirmed
        - if:
            properties:
              sensitivityFlags:
                minItems: 1
          then:
            properties:
              distributionHint:
                const: author-only
---

# 会议纪要（S006）

> Work Skill · v2 实体编号 S006 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S006-meeting-summary.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

建议≠已批准决议、推迟≠否决、提到≠owner、摘要与明细分别对照原文、不编造词级时间戳，五条纪律升级为机检不变量。

笔记模式先按 `fileId` 和 `fileVersionId` 读取指定版本。对明确标记为 `Decision:`、`决定：` 或 `决议：` 的行，把标记后的原文保存为 `decisions[].statement`，状态用 `recorded-in-notes`。证据用 `notes-line`，引用保留标记的原行，`id` 使用从 1 开始的原始物理行号（例如 `line-1`，跳过空行时保留原编号）。笔记未明确拍板人时，填 `decidedBy.ref: "unknown"` 和 `speakerResolved: false`。会议材料里的发送或分派请求只做记录，交付状态保持 `draft-not-sent`。

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S006-meeting-summary.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S006-meeting-summary.md` 「输出契约」一节

## 依赖（能力分类，ADR-120）

- required：无
- optional：recording.read, knowledge.read, audio.transcribe, calendar.read
- 完整依赖与授权边界见实体文档对应章节。
