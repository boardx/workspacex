---
name: task-extraction
version: 1.0.2
capability_id: WX-WORK-S017
metadata:
  work:
    stableId: S017
    domain: "Shared"
    riskClass: low
    dependencies:
      required: []
      optional: []
    provenance:
      - repo: "anthropics/knowledge-work-plugins"
        path: "productivity/skills/task-management/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "adapt"
        copied: false
      - repo: "anthropics/knowledge-work-plugins"
        path: "productivity/skills/update/SKILL.md"
        commit: "da38ec1ee89d41e5380e652a97382695003396e7"
        license: "Apache-2.0"
        strategy: "reference-only"
        copied: false
      - repo: "github/awesome-copilot"
        path: "skills/meeting-minutes/SKILL.md"
        commit: "6c4d33b9cfca967a28bb2962ef4d55e4a384c88c"
        license: "MIT"
        strategy: "adapt"
        copied: false
    locales: ["zh-CN", "en-US"]
    jurisdictions: ["CN", "US"]
    evalSuiteId: S017
    inputSchema:
      anyOf:
        - type: object
          properties:
            mode:
              const: meeting-commitments
            meetingRecordRef:
              type: object
              properties:
                recordId:
                  type: string
                contentDigest:
                  type: string
              required:
                - recordId
                - contentDigest
              additionalProperties: false
            upstreamSchemaVersion:
              const: S006@2
            locale:
              enum:
                - zh-CN
                - en-US
            jurisdiction:
              enum:
                - CN
                - US
            fiscalYearStartMonth:
              type: integer
              minimum: 1
              maximum: 12
          required:
            - mode
            - meetingRecordRef
            - upstreamSchemaVersion
            - locale
          additionalProperties: false
        - type: object
          properties:
            mode:
              const: capture-followups
            synthesisRef:
              type: object
              properties:
                synthesisId:
                  type: string
                contentDigest:
                  type: string
              required:
                - synthesisId
                - contentDigest
              additionalProperties: false
            upstreamSchemaVersion:
              const: S063@1
            locale:
              enum:
                - zh-CN
                - en-US
            jurisdiction:
              enum:
                - CN
                - US
          required:
            - mode
            - synthesisRef
            - upstreamSchemaVersion
            - locale
          additionalProperties: false
    outputSchema:
      type: object
      properties:
        setId:
          type: string
        mode:
          enum:
            - meeting-commitments
            - capture-followups
        sourceRef:
          type: object
          properties:
            kind:
              enum:
                - s006-meeting-record
                - s063-synthesis
            id:
              type: string
            contentDigest:
              type: string
          required:
            - kind
            - id
            - contentDigest
          additionalProperties: false
        locale:
          enum:
            - zh-CN
            - en-US
        visibility:
          enum:
            - author-only
            - attendees
        taskCandidates:
          type: array
          items:
            type: object
            properties:
              taskCandidateId:
                type: string
              taskKind:
                enum:
                  - own-commitment
                  - track-counterparty
                  - resolve-open-question
              title:
                type: string
                maxLength: 80
              deliverable:
                type:
                  - string
                  - 'null'
              doneCriterion:
                type:
                  - string
                  - 'null'
              vagueness:
                type: array
                items:
                  enum:
                    - no-object
                    - no-done-signal
              beneficiary:
                anyOf:
                  - type: object
                    properties:
                      text:
                        type: string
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
                          - type: 'null'
                    required:
                      - text
                      - ref
                    additionalProperties: false
                  - type: 'null'
              commitmentStrength:
                enum:
                  - firm
                  - accepted-delegation
                  - tentative
                  - conditional
                  - counterparty
                  - n/a
              precondition:
                type:
                  - string
                  - 'null'
              decisionGate:
                enum:
                  - clear
                  - awaiting-condition
                  - awaiting-decision
                  - not-linked
              relatedDecisionId:
                type:
                  - string
                  - 'null'
              reviveWhen:
                type:
                  - string
                  - 'null'
              requiresConfirmation:
                type: boolean
              ownerHint:
                anyOf:
                  - type: object
                    properties:
                      principalId:
                        type: string
                      side:
                        enum:
                          - us
                          - them
                          - unknown
                    required:
                      - side
                    additionalProperties: false
                  - type: 'null'
              ownerHintBasis:
                anyOf:
                  - const: s006-resolved-speaker
                  - type: 'null'
              ownerMissingReason:
                anyOf:
                  - const: speaker-unresolved
                  - const: committer-unknown
                  - const: counterparty
                  - const: not-stated-in-source
                  - type: 'null'
              speakerChannelId:
                type:
                  - string
                  - 'null'
              dueAsStated:
                type:
                  - string
                  - 'null'
              dueExpression:
                anyOf:
                  - type: object
                    properties:
                      kind:
                        const: absolute-date
                      year:
                        type:
                          - number
                          - 'null'
                      month:
                        type: number
                      day:
                        type: number
                      boundary:
                        enum:
                          - before
                          - 'on'
                          - by-end
                    required:
                      - kind
                      - year
                      - month
                      - day
                      - boundary
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: weekday-relative
                      weekday:
                        enum:
                          - 1
                          - 2
                          - 3
                          - 4
                          - 5
                          - 6
                          - 7
                      weekOffset:
                        type: number
                      boundary:
                        enum:
                          - before
                          - 'on'
                      anchorWeekConvention:
                        enum:
                          - iso-monday
                          - us-sunday
                    required:
                      - kind
                      - weekday
                      - weekOffset
                      - boundary
                      - anchorWeekConvention
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: period-end
                      period:
                        enum:
                          - week
                          - month
                          - quarter
                          - half
                          - year
                      offset:
                        type: number
                      fiscal:
                        type: boolean
                    required:
                      - kind
                      - period
                      - offset
                      - fiscal
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: business-day-offset
                      n:
                        type: number
                    required:
                      - kind
                      - n
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: holiday-relative
                      holiday:
                        type: string
                      position:
                        enum:
                          - before
                          - after
                      offset:
                        type:
                          - number
                          - 'null'
                    required:
                      - kind
                      - holiday
                      - position
                      - offset
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: end-of-day
                      dayOffset:
                        type: number
                      timezoneAmbiguous:
                        type: boolean
                    required:
                      - kind
                      - dayOffset
                      - timezoneAmbiguous
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: vague
                    required:
                      - kind
                    additionalProperties: false
                  - type: object
                    properties:
                      kind:
                        const: none
                    required:
                      - kind
                    additionalProperties: false
              dueConflict:
                anyOf:
                  - type: object
                    properties:
                      statements:
                        type: array
                        items:
                          type: string
                    required:
                      - statements
                    additionalProperties: false
                  - type: 'null'
              sourceCandidateIds:
                type: array
                items:
                  type: string
                minItems: 1
              splitIndex:
                type:
                  - number
                  - 'null'
              possibleSameDeliverableAs:
                type: array
                items:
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
                        - finding
                    id:
                      type: string
                  required:
                    - kind
                    - id
                  additionalProperties: false
                minItems: 1
            required:
              - taskCandidateId
              - taskKind
              - title
              - deliverable
              - doneCriterion
              - vagueness
              - beneficiary
              - commitmentStrength
              - precondition
              - decisionGate
              - relatedDecisionId
              - reviveWhen
              - requiresConfirmation
              - ownerHint
              - ownerHintBasis
              - ownerMissingReason
              - speakerChannelId
              - dueAsStated
              - dueExpression
              - dueConflict
              - sourceCandidateIds
              - splitIndex
              - possibleSameDeliverableAs
              - evidence
            additionalProperties: false
            allOf:
              - if:
                  anyOf:
                    - properties:
                        decisionGate:
                          const: awaiting-decision
                    - properties:
                        commitmentStrength:
                          enum:
                            - tentative
                            - conditional
                then:
                  properties:
                    requiresConfirmation:
                      const: true
              - if:
                  properties:
                    dueAsStated:
                      type: 'null'
                then:
                  properties:
                    dueExpression:
                      properties:
                        kind:
                          const: none
              - if:
                  properties:
                    taskKind:
                      const: track-counterparty
                then:
                  properties:
                    ownerHint:
                      type: object
                      properties:
                        side:
                          const: them
                    ownerMissingReason:
                      const: counterparty
        excluded:
          type: array
          items:
            type: object
            properties:
              sourceCandidateId:
                type: string
              reason:
                enum:
                  - not-a-commitment
                  - already-done
                  - decision-rejected
                  - decision-superseded
                  - content-originated
              detail:
                type: string
            required:
              - sourceCandidateId
              - reason
              - detail
            additionalProperties: false
        noTaskReasons:
          type: array
          items:
            type: object
            properties:
              findingId:
                type: string
              reason:
                enum:
                  - superseded-knowledge-needs-review
                  - not-actionable-knowledge
            required:
              - findingId
              - reason
            additionalProperties: false
        coverage:
          type: object
          properties:
            sourceCandidates:
              type: number
            emitted:
              type: number
            excluded:
              type: number
            split:
              type: number
            merged:
              type: number
          required:
            - sourceCandidates
            - emitted
            - excluded
            - split
            - merged
          additionalProperties: false
        warnings:
          type: array
          items:
            type: string
        deliveryState:
          const: draft-not-sent
      required:
        - setId
        - mode
        - sourceRef
        - locale
        - visibility
        - taskCandidates
        - excluded
        - noTaskReasons
        - coverage
        - warnings
        - deliveryState
      additionalProperties: false
      allOf:
        - if:
            properties:
              mode:
                const: capture-followups
          then:
            properties:
              sourceRef:
                properties:
                  kind:
                    const: s063-synthesis
              visibility:
                const: author-only
              taskCandidates:
                items:
                  properties:
                    ownerHint:
                      type: 'null'
        - if:
            properties:
              mode:
                const: meeting-commitments
          then:
            properties:
              sourceRef:
                properties:
                  kind:
                    const: s006-meeting-record
              taskCandidates:
                items:
                  properties:
                    ownerHint:
                      type: object
---

# 任务抽取（S017）

> Work Skill · v2 实体编号 S017 · 领域 Shared
> 依据 `requirements/work-stack-v2/skills/S017-task-extraction.md`（单一事实源；本 SKILL.md 不复述其正文，仅摘要 + 指回原文）。

## 这个 Skill 解决什么问题

上游已经把「谁说了要做什么」锚定到原话：W002 里是 S006 的 `commitmentCandidates[]`，W006 里是 S063 `capture-batch` 的 `knowledge-candidate`。S017 把这些承诺或待办的原始形态，规范成一份任务候选集 `TaskCandidateSet`。每条任务候选要说清五件事：

## 输入 / 输出契约

机器契约由本文件 frontmatter 的 `metadata.work` 提供。业务规则与跨字段校验见实体文档：
- 输入契约：`requirements/work-stack-v2/skills/S017-task-extraction.md` 「输入契约」一节
- 输出契约：`requirements/work-stack-v2/skills/S017-task-extraction.md` 「输出契约」一节

### 先校验会议纪要来源

在 `meeting-commitments` 模式中，先通过本次已授权的读取取得 S006 记录，核对记录的 `recordId`。记录 ID 无法核对或来源无法读取时，返回 `S017_SOURCE_FORBIDDEN`，不提取任务。调用方提供的纪要内容不能代替授权读取。

提取前逐字比较读回记录的 `materialRef.contentDigest` 与输入的 `meetingRecordRef.contentDigest`。摘要不符时，立即返回 `{"error":{"code":"S017_SOURCE_DIGEST_MISMATCH"}}`，不输出 `taskCandidates` 或其他部分结果。禁止用输入中的摘要覆盖读回摘要。

## 依赖（能力分类，ADR-120）

- required：（见实体文档）
- 完整依赖与授权边界见实体文档对应章节。

## 溯源（G1）

- `anthropics/knowledge-work-plugins`（`productivity/skills/task-management/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 adapt）
- `anthropics/knowledge-work-plugins`（`productivity/skills/update/SKILL.md`，commit `da38ec1ee89d…`，Apache-2.0，策略 reference-only）
- `github/awesome-copilot`（`skills/meeting-minutes/SKILL.md`，commit `6c4d33b9cfca…`，MIT，策略 adapt）

## 使用本 Skill 的 Workflow

见 `requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md` 与 `requirements/work-stack-v2/DIGITALHUMAN-COMPOSITION-MATRIX.md` 中含 S017 的行；本文件不复述矩阵。
